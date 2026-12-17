import { randomBytes } from 'node:crypto'
import { z } from 'zod'

// Chat widget iframe (FR-CHAN-08). A tiny self-contained page instead of the Nuxt app: no app
// bundle or session code is exposed to third-party sites. Only the business's own website may
// frame it (CSP frame-ancestors from the channel's allowed origins, SEC-HD-2).
export default defineEventHandler(async (event) => {
  const { key } = await getValidatedQuery(event, z.object({ key: z.string().max(64) }).parse)
  const channel = await loadWebchatChannel({ key })
  if (!channel) {
    // Answer directly: a thrown error would render the Nuxt error page, whose auth
    // middleware redirects browsers to /login inside the third-party iframe.
    setResponseStatus(event, 404)
    setHeaders(event, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' })
    return 'Chat tidak tersedia'
  }
  const nonce = randomBytes(16).toString('base64')
  // Turnstile (litar M-2r) when a site key is configured; its script and iframe come from Cloudflare.
  const siteKey = useRuntimeConfig(event).public.turnstileSiteKey
  const cf = siteKey ? ' https://challenges.cloudflare.com' : ''
  removeResponseHeader(event, 'X-Frame-Options')
  setHeaders(event, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Security-Policy': [
      'default-src \'none\'',
      `script-src 'nonce-${nonce}'${cf}`,
      `frame-src ${cf ? cf.trim() : '\'none\''}`,
      `style-src 'nonce-${nonce}'`,
      'connect-src \'self\'',
      'img-src \'self\' data:',
      `frame-ancestors ${frameAncestors(channel.config.allowedOrigins)}`,
      'base-uri \'none\'',
      'form-action \'none\''
    ].join('; ')
  })
  const cfg = JSON.stringify({ key, title: channel.config.title ?? channel.name, siteKey: siteKey || null }).replace(/</g, '\\u003c')
  const tsScript = siteKey ? `<script nonce="${nonce}" src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=hemaTsReady" async defer></script>` : ''
  return WIDGET_HTML.replaceAll('__NONCE__', () => nonce).replace('__CONFIG__', () => cfg).replace('__TURNSTILE__', () => tsScript)
})

const WIDGET_HTML = /* html */ `<!doctype html>
<html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Chat</title>
<style nonce="__NONCE__">
:root{--bg:#fff;--fg:#18181b;--muted:#71717a;--line:#e4e4e7;--soft:#f4f4f5;--primary:#059669;--on-primary:#fff;--radius:14px;font:14px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color-scheme:light dark}
@media (prefers-color-scheme:dark){:root{--bg:#09090b;--fg:#fafafa;--muted:#a1a1aa;--line:#27272a;--soft:#18181b;--primary:#10b981;--on-primary:#052e16}}
*{box-sizing:border-box}html,body{margin:0;height:100%;background:var(--bg);color:var(--fg)}
[hidden]{display:none!important}
.app{display:flex;flex-direction:column;height:100%}
header{padding:14px 16px;border-bottom:1px solid var(--line);font-weight:600}
header small{display:block;font-weight:400;color:var(--muted);font-size:12px}
main{flex:1;overflow-y:auto;padding:12px 16px;display:flex;flex-direction:column;gap:8px}
.msg{max-width:80%;padding:8px 12px;border-radius:var(--radius);white-space:pre-wrap;word-wrap:break-word}
.them{background:var(--soft);align-self:flex-start;border-bottom-left-radius:4px}
.me{background:var(--primary);color:var(--on-primary);align-self:flex-end;border-bottom-right-radius:4px}
.msg time{display:block;font-size:11px;opacity:.7;margin-top:2px}
form{display:flex;gap:8px;padding:10px;border-top:1px solid var(--line)}
input,textarea{flex:1;font:inherit;color:inherit;background:var(--bg);border:1px solid var(--line);border-radius:10px;padding:9px 11px;resize:none}
input:focus,textarea:focus,button:focus-visible{outline:2px solid var(--primary);outline-offset:1px}
button{font:inherit;font-weight:600;border:0;border-radius:10px;padding:9px 14px;background:var(--primary);color:var(--on-primary);cursor:pointer}
button:disabled{opacity:.5;cursor:default}
.start{padding:16px;display:flex;flex-direction:column;gap:10px}
.start p{margin:0;color:var(--muted);font-size:13px}.start label{font-size:13px;font-weight:500;display:flex;flex-direction:column;gap:4px}
.err{color:#dc2626;font-size:13px;min-height:1em}
.start label.consent{flex-direction:row;align-items:flex-start;gap:8px;font-weight:400;color:var(--muted)}
.consent input{flex:none;margin-top:3px;accent-color:var(--primary)}.consent a{color:var(--primary)}
</style></head>
<body><div class="app">
<header id="title"></header>
<section id="start" class="start" hidden>
  <p>Isi nama untuk mulai chat. Nomor WhatsApp opsional, agar kami bisa menghubungi lagi.</p>
  <label>Nama<input id="name" autocomplete="name" maxlength="80" required></label>
  <label>No. WhatsApp (opsional)<input id="phone" inputmode="tel" autocomplete="tel" maxlength="32"></label>
  <label class="consent"><input id="consent" type="checkbox"> <span>Saya setuju data dan pesan saya diproses sesuai <a href="/privacy" target="_blank" rel="noopener">Kebijakan Privasi</a> untuk keperluan layanan.</span></label>
  <div id="ts"></div>
  <div class="err" id="err" role="alert"></div>
  <button id="go" type="button">Mulai chat</button>
</section>
<main id="list" hidden aria-live="polite"></main>
<form id="composer" hidden><textarea id="text" rows="1" maxlength="2000" placeholder="Tulis pesan…" aria-label="Tulis pesan"></textarea><button id="send">Kirim</button></form>
</div>
<script nonce="__NONCE__">
(() => {
  const cfg = __CONFIG__
  const $ = id => document.getElementById(id)
  const store = 'hema-chat:' + cfg.key
  let token = null, greeting = '', last = null, timer = null, tsToken = null, tsId = null
  window.hemaTsReady = () => {
    tsId = window.turnstile.render('#ts', { sitekey: cfg.siteKey, action: 'webchat', callback: t => { tsToken = t }, 'expired-callback': () => { tsToken = null }, 'error-callback': () => { tsToken = null } })
  }
  try { const s = JSON.parse(localStorage.getItem(store) || 'null'); if (s && s.token) { token = s.token; greeting = s.greeting || '' } } catch {}
  $('title').textContent = cfg.title
  const fmt = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' })
  const seen = new Set()
  function bubble(text, mine, at) {
    const d = document.createElement('div'); d.className = 'msg ' + (mine ? 'me' : 'them'); d.textContent = text
    if (at) { const t = document.createElement('time'); t.textContent = fmt.format(new Date(at)); d.appendChild(t) }
    $('list').appendChild(d); $('list').scrollTop = $('list').scrollHeight
  }
  async function api(path, opts = {}) {
    const r = await fetch('/api/public/chat/' + path, { ...opts, headers: { 'content-type': 'application/json', ...(token ? { 'x-chat-token': token } : {}) } })
    if (r.status === 401) { localStorage.removeItem(store); token = null; show(); throw new Error('Sesi berakhir, silakan mulai lagi') }
    const body = await r.json().catch(() => ({}))
    if (!r.ok) throw new Error(body.message || 'Gagal, coba lagi')
    return body
  }
  async function poll() {
    try {
      const r = await api('messages' + (last ? '?after=' + encodeURIComponent(last) : ''))
      for (const m of r.items) { if (seen.has(m.id)) continue; seen.add(m.id); bubble(m.body || '', m.mine, m.createdAt); last = m.createdAt }
    } catch {}
    timer = setTimeout(poll, document.hidden ? 10000 : 3000)
  }
  function show() {
    const on = !!token
    $('start').hidden = on; $('list').hidden = !on; $('composer').hidden = !on
    if (on) { $('list').textContent = ''; seen.clear(); last = null; if (greeting) bubble(greeting, false); clearTimeout(timer); poll() }
  }
  $('go').onclick = async () => {
    $('err').textContent = ''
    if (!$('consent').checked) { $('err').textContent = 'Centang persetujuan Kebijakan Privasi dulu.'; return }
    if (cfg.siteKey && !tsToken) { $('err').textContent = 'Tunggu verifikasi keamanan selesai.'; return }
    $('go').disabled = true
    try {
      const r = await api('session', { method: 'POST', body: JSON.stringify({ key: cfg.key, name: $('name').value, phone: $('phone').value || undefined, consent: true, turnstileToken: tsToken || undefined }) })
      token = r.token; greeting = r.greeting; localStorage.setItem(store, JSON.stringify({ token, greeting })); show()
    } catch (e) { $('err').textContent = e.message; if (tsId !== null) { tsToken = null; window.turnstile.reset(tsId) } } finally { $('go').disabled = false }
  }
  $('composer').onsubmit = async (e) => {
    e.preventDefault(); const text = $('text').value.trim(); if (!text) return
    $('send').disabled = true
    try { await api('messages', { method: 'POST', body: JSON.stringify({ text }) }); $('text').value = ''; clearTimeout(timer); poll() } catch (err) { bubble(err.message, false) } finally { $('send').disabled = false }
  }
  $('text').onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('composer').requestSubmit() } }
  show()
})()
</script>__TURNSTILE__</body></html>`
