// Where to send people back to. Behind Cloud Run, request.url is the
// container's own address (http://0.0.0.0:8080/…), so a redirect built from it
// sends people nowhere. APP_URL is the public address; request.url is only the
// fallback for local runs where APP_URL isn't set. No server-only import:
// proxy.ts uses it too.
export function appRedirect(path: string, request: Request) {
  return new URL(path, process.env.APP_URL || request.url);
}
