import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import vm from 'node:vm';
import {puedeAbrirPantalla, PANTALLA_LIBRO_BANCARIO} from '../src/utils/permisosAplicacion.ts';
const mod={exports:{}};
vm.runInNewContext(ts.transpileModule(readFileSync(new URL('../src/utils/libroBancario.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{module:mod,exports:mod.exports,require:()=>({}),Date,Map,Set,Number,JSON});
const {prepararExtracto,ordenarMovimientos}=mod.exports;
const row=(ref,amount,balance,date='11/02/2026')=>[date,'NOTA', 'TRANSFERENCIA',String(amount),String(balance),String(balance),ref,'MATRIZ'];
const sheets=rows=>[{sheet:'Banco',data:[['Desde:','11/01/2026'],['Hasta:','11/30/2026'],['Cuenta:','00000012345'],['Moneda:','DOLAR'],['FECHA PROCESO','TRANSACCIÓN','CAUSAL','TOTAL','SALDO CONTABLE','SALDO DISPONIBLE','REFERENCIA','OFICINA'],...rows]}];
const parse=(rows,inicial)=>prepararExtracto('nov.xlsx',sheets(rows),'a'.repeat(64),inicial);
test('Flujo de caja conserva Tesorería: permiso exacto o administrador, con denegaciones prioritarias',()=>{
 const p=PANTALLA_LIBRO_BANCARIO;
 assert.equal(puedeAbrirPantalla(p,'ADMINISTRADOR',[]),true);
 assert.equal(puedeAbrirPantalla(p,'ANALISTA',[p]),true);
 assert.equal(puedeAbrirPantalla(p,'ANALISTA',['Pagos y Finanzas · Cuentas por Pagar']),false);
 assert.equal(puedeAbrirPantalla(p,'ADMINISTRADOR',[p],[p]),false);
});
test('Ordena todas las operaciones por sus saldos, conserva débitos y créditos, y enlaza días con ciclos',()=>{
 const r=parse([row('c',-20,180),row('a',100,200),row('b',-10,190),row('d',10,200),row('e',-50,130,'11/03/2026')]);
 assert.equal(r.inicial,'100.00');assert.equal(r.final,'130.00');assert.equal(r.filas.length,5);
 let balance=100;for(const f of r.filas){balance+=Number(f.importe);assert.equal(balance,Number(f.saldo))}
 assert.equal(r.filas.at(-1).fecha,'2026-11-03');
});
test('El primer día cíclico requiere saldo confirmado, incluido cero; acepta un extracto sin movimientos con ese saldo',()=>{
 const rows=[row('1',50,50),row('2',-50,0)];
 assert.throws(()=>parse(rows),/saldo inicial/);
 assert.equal(parse(rows,'0').final,'0.00');
 assert.equal(parse([],'0').filas.length,0);
 assert.throws(()=>parse([]),/saldo inicial/);
});
test('No admite huecos de saldo, subciclos desconectados, repeticiones ni datos incompletos',()=>{
 for(const rows of [
  [row('1',10,110),row('2',-5,200)],
  [row('1',10,110),row('2',5,205),row('3',-5,200)],
  [row('1',10,110),row('1',10,110)],
  [row('1',0,100)], [row('',10,110)], [row('1','1.001',110)],
  [row('1',10,110,'11/31/2026')], [row('1',10,110,'12/01/2026')],
  [row('1',10,110).map((v,i)=>i===4?'':v)],
 ]) assert.throws(()=>parse(rows));
 assert.throws(()=>parse([row('1',10,110)],'90'),/no coincide/);
});
test('La referencia repetida con comisión distinta es un movimiento distinto; cuenta y moneda son obligatorias',()=>{
 assert.equal(parse([row('1',-10,90),row('1',-.41,89.59)]).filas.length,2);
 const h=sheets([row('1',10,110)]);h[0].data[3][1]='EURO';assert.throws(()=>prepararExtracto('nov.xlsx',h,'a'.repeat(64)));
});
if(process.env.CIBUSPAN_BANCO_FILAS) test('Extracto real externo: todos los movimientos, débitos, créditos y saldos sin datos privados versionados',()=>{
 const input=JSON.parse(readFileSync(process.env.CIBUSPAN_BANCO_FILAS,'utf8'));
 const expected=JSON.parse(readFileSync(process.env.CIBUSPAN_BANCO_RESULTADO,'utf8'));
 const r=prepararExtracto('noviembre.xlsx',input,'a'.repeat(64));
 assert.equal(r.filas.length,expected.movements);assert.equal(r.inicial,(expected.opening_cents/100).toFixed(2));assert.equal(r.final,(expected.closing_cents/100).toFixed(2));
 assert.equal(r.filas.filter(f=>Number(f.importe)>0).length,expected.credits);
 assert.equal(r.filas.filter(f=>Number(f.importe)<0).length,expected.debits);
 assert.equal(r.filas.reduce((n,f)=>n+Math.round(Number(f.importe)*100),0),expected.inflows_cents-expected.outflows_cents);
});
