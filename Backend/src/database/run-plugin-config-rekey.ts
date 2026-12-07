import source from './migration-data-source';
import { rekeyPluginConfigs } from './rekey-plugin-configs';

async function main() {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length === 1 && args[0] !== '--apply')) {
    throw new Error('Use no argument for dry-run or --apply to write.');
  }
  await source.initialize();
  try {
    console.log(
      JSON.stringify({
        mode: args.length ? 'apply' : 'dry-run',
        ...(await rekeyPluginConfigs(source, args.length > 0)),
      }),
    );
  } finally {
    await source.destroy();
  }
}

void main().catch(() => {
  // Driver errors can contain write parameters. Never print them here.
  console.error(
    'Plugin configuration migration failed. Verify the database, input data, keyring and migration access.',
  );
  process.exitCode = 1;
});
