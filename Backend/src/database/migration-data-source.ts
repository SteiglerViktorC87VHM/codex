import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { databaseOptions } from './database-options';

export default new DataSource({
  ...databaseOptions(key => {
    const value = process.env[key];
    if (!value) throw new Error(`Missing ${key}`);
    return value;
  }),
  entities: [
    join(__dirname, '../modules/**/*.entity.js'),
    join(__dirname, '../modules/store/entities/store-config.js'),
  ],
});
