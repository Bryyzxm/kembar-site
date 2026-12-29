import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {makeD1,SCHEMA_SQL} from './helpers/d1.js';
test('existing Polar schema migrates without changing a lifetime key or order',()=>{
 const migration=readFileSync(new URL('../migrations/0003_accounts.sql',import.meta.url),'utf8');
 assert.ok(SCHEMA_SQL.includes(migration));
 const {raw}=makeD1(SCHEMA_SQL.split(migration)[0]);
 raw.exec("INSERT INTO orders(order_id,email,amount_idr,created_at) VALUES ('old','a@example.org',1,'2025'); INSERT INTO licenses VALUES('test','old','a@example.org','original','active',NULL,'2025')");
 for(const file of ['0003_accounts','0004_settlement','0005_renewals','0006_reconciliation','0007_payment_method','0008_payment_operations','0009_environment','0010_terms','0011_early_access']){
   const sql=readFileSync(new URL(`../migrations/${file}.sql`,import.meta.url),'utf8');
   assert.ok(SCHEMA_SQL.includes(sql),file);raw.exec(sql);
 }
 assert.equal(raw.prepare('SELECT count(*) n FROM inventory WHERE opened=1').get().n,0);
 assert.equal(raw.prepare("SELECT kind FROM orders WHERE order_id='old' AND review_reason IS NULL AND method IS NULL AND payment_minutes IS NULL").get().kind,'legacy');
 assert.deepEqual(raw.prepare('PRAGMA foreign_key_check').all(),[]);
 assert.equal(raw.prepare('SELECT plan FROM licenses JOIN orders USING(order_id) WHERE expires_at IS NULL').get().plan,'original');
});
