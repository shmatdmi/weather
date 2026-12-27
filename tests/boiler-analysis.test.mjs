import test from 'node:test';
import assert from 'node:assert/strict';
import {analyze, unusual} from '../boiler-analysis.mjs';
const start = Date.UTC(2026,11,27,6);
function tick(a,i,flame=false,pressure=1) {
  const time = start+i*60000;
  return analyze(a,{online:true,time,flame,pressure},time);
}
test('six starts, duplicate readings, cooldown and gap',()=>{
  const a = {};
  const messages = Array.from({length:25},(_,i)=>tick(a,i,Boolean(i%2))).flat();
  assert.equal(messages.length,1);
  assert.match(messages[0],/Частые/);
  tick(a,24,true);
  tick(a,50,true);
  assert.equal(a.rows[0].starts,12);
  assert.equal(a.rows[0].seen,24*60000);
});
test('declining pressure and one Moscow morning report across restart',()=>{
  const a = {};
  const messages = Array.from({length:1440},(_,i)=>tick(a,i,false,1.6-0.1*Math.min(6,Math.floor(i/60)))).flat();
  assert.equal(messages.filter(x=>x.includes('давление')).length,1);
  assert.match(tick(a,1440)[0],/2026-12-27 МСК/);
  assert.deepEqual(tick(JSON.parse(JSON.stringify(a)),1441),[]);
});
test('model requires history and flags changed duty',()=>{
  const normal = {seen:3600000,on:600000,starts:1};
  const high = {...normal,on:3500000};
  const history = Array.from({length:48},()=>({...normal}));
  assert.equal(unusual(high,history.slice(1)),false);
  assert.equal(unusual(normal,history),false);
  assert.equal(unusual(high,history),true);
});
