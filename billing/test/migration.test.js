import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {makeD1,SCHEMA_SQL} from './helpers/d1.js';
test('existing Polar schema migrates without changing a lifetime key or order',()=>{
 const migration=readFileSync(new URL('../migrations/0003_accounts.sql',import.meta.url),'utf8');
 assert.ok(SCHEMA_SQL.includes(migration));
 const {raw}=makeD1(SCHEMA_SQL.split(migration)[0]);
 raw.exec("INSERT INTO orders(order_id,email,amount_idr,created_at) VALUES ('old','a@example.org',1,'2025'); INSERT INTO licenses VALUES('test','old','a@example.org','original','active',NULL,'2025')");
 raw.exec(migration);
 assert.equal(raw.prepare('SELECT plan FROM licenses JOIN orders USING(order_id) WHERE expires_at IS NULL').get().plan,'original');
});
