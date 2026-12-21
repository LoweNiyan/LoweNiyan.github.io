import { dev } from 'astro';

// The IPC connection belongs to the admin process. Don't orphan a preview on window close.
if (!process.send) throw Error('请从管理后台启动预览');
process.once('disconnect', () => process.exit(0));
try {
  const server = await dev({
    server: { host: '127.0.0.1', port: 4321, open: false },
    cacheDir: './node_modules/.astro-admin',
    vite: { cacheDir: 'node_modules/.vite-admin', server: { strictPort: false } },
  });
  process.on('message', async (action) => {
    if (action === 'stop') {
      await server.stop();
      process.exit(0);
    }
  });
  process.send({ port: server.address.port });
} catch (error) {
  console.error(error);
  process.send({ error: error.message }, () => process.exit(1));
}
