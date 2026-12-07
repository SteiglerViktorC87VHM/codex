import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { databaseOptions } from './database-options';

export default new DataSource({
  ...databaseOptions((key) => process.env[key], true),
  entities: [
    join(__dirname, '../modules/**/*.entity.js'),
    join(__dirname, '../modules/store/entities/store-config.js'),
  ],
});
