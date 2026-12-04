/** Starts the app on a random port and returns a fetch helper bound to it. */
export async function startServer(app) {
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  return {
    request: (path, init) => fetch(`${baseUrl}${path}`, init),
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
