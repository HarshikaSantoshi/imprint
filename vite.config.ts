import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import wordprintPoemHandler, {
  type PoemApiRequest,
  type PoemApiResponse,
} from './api/wordprint-poem';

declare const process: { cwd(): string; env: Record<string, string | undefined> };

function wordprintPoemApi(): Plugin {
  return {
    name: 'wordprint-poem-api',
    configureServer(server) {
      server.middlewares.use('/api/wordprint-poem', (req, res, next) => {
        void wordprintPoemHandler(
          req as unknown as PoemApiRequest,
          res as unknown as PoemApiResponse,
        ).catch(next);
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  if (env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_API_KEY) {
    process.env.ANTHROPIC_API_KEY = env.ANTHROPIC_API_KEY;
  }
  return {
    plugins: [react(), wordprintPoemApi()],
    server: { port: 5173 },
  };
});
