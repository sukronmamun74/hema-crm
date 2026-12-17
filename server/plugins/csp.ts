import { randomBytes } from 'node:crypto'

// Nonce-based CSP for SSR HTML (SEC-HD-2). Every <script> Nuxt renders gets the per-request
// nonce; 'strict-dynamic' lets those trusted scripts load the app's chunks. Inline event
// handlers and injected scripts without the nonce are blocked.
export default defineNitroPlugin((nitro) => {
  nitro.hooks.hook('render:html', (html, { event }) => {
    const nonce = randomBytes(16).toString('base64')
    const addNonce = (chunk: string) => chunk.replace(/<script(?![^>]*\bnonce=)/g, `<script nonce="${nonce}"`)
    html.head = html.head.map(addNonce)
    html.bodyPrepend = html.bodyPrepend.map(addNonce)
    html.body = html.body.map(addNonce)
    html.bodyAppend = html.bodyAppend.map(addNonce)

    const dev = import.meta.dev
    const policy = [
      'default-src \'self\'',
      `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' https://challenges.cloudflare.com${dev ? ' \'unsafe-eval\'' : ''}`,
      'style-src \'self\' \'unsafe-inline\'',
      'img-src \'self\' data: blob:',
      'font-src \'self\' data:',
      `connect-src 'self'${dev ? ' ws: wss:' : ''}`,
      'frame-src https://challenges.cloudflare.com',
      // Only our own service worker (SEC-PUSH-7).
      'worker-src \'self\'',
      'manifest-src \'self\'',
      'frame-ancestors \'none\'',
      'base-uri \'self\'',
      'form-action \'self\'',
      'object-src \'none\''
    ].join('; ')
    setHeader(event, 'Content-Security-Policy', policy)
  })
})
