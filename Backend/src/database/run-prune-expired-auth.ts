import source from './migration-data-source';
import { pruneExpiredAuth } from './prune-expired-auth';

async function main() {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length === 1 && args[0] !== '--apply')) {
    throw new Error('Use no argument for dry-run or --apply to write.');
  }
  const apply = args.length === 1;
  await source.initialize();
  try {
    console.log(
      JSON.stringify({
        mode: apply ? 'apply' : 'dry-run',
        ...(await pruneExpiredAuth(source, apply)),
      }),
    );
  } finally {
    await source.destroy();
  }
}

void main().catch(() => {
  console.error(
    'Authentication data maintenance failed. Verify the database and maintenance access.',
  );
  process.exitCode = 1;
});
