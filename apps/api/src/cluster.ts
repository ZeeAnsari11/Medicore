import cluster from 'node:cluster';
import { availableParallelism } from 'node:os';

/**
 * Runs one API process per CPU core (WEB_CONCURRENCY overrides) and restarts any that dies, so a single busy or
 * crashed process does not stop the others. Needs REDIS_URL so the processes share their cache and rate limits.
 */
const workers = Math.max(1, parseInt(process.env.WEB_CONCURRENCY ?? '', 10) || availableParallelism());

if (cluster.isPrimary) {
  for (let i = 0; i < workers; i++) cluster.fork();
  cluster.on('exit', (worker, code) => {
    console.error(`API worker ${worker.process.pid} exited (${code}); starting a new one`);
    cluster.fork();
  });
} else {
  void import('./main.js');
}
