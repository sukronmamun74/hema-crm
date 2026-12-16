export default defineEventHandler((event) => {
  applyFormCors(event)
  setResponseStatus(event, 204)
  return null
})
