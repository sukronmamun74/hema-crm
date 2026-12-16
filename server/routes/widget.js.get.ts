// Embed loader (FR-CHAN-08): <script src="https://crm.example/widget.js" data-key="…" async></script>
// Adds a launcher button and the chat iframe. Runs on the business's website, so it touches
// nothing but its own two elements and reads nothing from the page.
export default defineEventHandler((event) => {
  setHeaders(event, {
    'Content-Type': 'text/javascript; charset=utf-8',
    'Cache-Control': 'public, max-age=3600',
    'Cross-Origin-Resource-Policy': 'cross-origin'
  })
  return LOADER
})

const LOADER = `(() => {
  const s = document.currentScript
  const key = s && s.dataset.key
  if (!key || document.getElementById('hema-chat-frame')) return
  const origin = new URL(s.src).origin
  const label = s.dataset.label || 'Chat dengan kami'
  const btn = document.createElement('button')
  btn.type = 'button'; btn.textContent = label; btn.setAttribute('aria-expanded', 'false')
  Object.assign(btn.style, { position: 'fixed', right: '20px', bottom: '20px', zIndex: 2147483646, padding: '12px 18px', borderRadius: '999px', border: '0', background: s.dataset.color || '#059669', color: '#fff', font: '600 14px system-ui,sans-serif', boxShadow: '0 6px 20px rgba(0,0,0,.2)', cursor: 'pointer' })
  const frame = document.createElement('iframe')
  frame.id = 'hema-chat-frame'; frame.title = label; frame.src = origin + '/widget?key=' + encodeURIComponent(key)
  frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms')
  Object.assign(frame.style, { position: 'fixed', right: '20px', bottom: '80px', width: 'min(370px, calc(100vw - 40px))', height: 'min(560px, calc(100vh - 110px))', border: '0', borderRadius: '16px', boxShadow: '0 12px 40px rgba(0,0,0,.25)', zIndex: 2147483647, display: 'none', background: '#fff' })
  btn.onclick = () => { const open = frame.style.display === 'none'; frame.style.display = open ? 'block' : 'none'; btn.setAttribute('aria-expanded', String(open)) }
  document.body.append(frame, btn)
})()
`
