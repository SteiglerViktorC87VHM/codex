import assert from 'node:assert/strict';
import test from 'node:test';
import { BuilderHistory } from '../src/lib/builder-history.ts';

const blocks = (text) => [{ id:'fixture',type:'TEXT',content:{text},styles:{} }];
test('Builder history coalesces typing and keeps each page isolated', () => {
  const history = new BuilderHistory();
  history.record('one',blocks('initial'),'text',1_000);
  history.record('one',blocks('first key'),'text',1_010);
  history.record('two',blocks('other initial'),'text',1_020);
  assert.deepEqual(history.undo('one',blocks('typed')),blocks('initial'));
  assert.deepEqual(history.undo('two',blocks('other typed')),blocks('other initial'));
  assert.deepEqual(history.redo('one',blocks('initial')),blocks('typed'));
  assert.equal(history.canRedo('one'),false);
});
test('Builder history bounds snapshots and protects an oversized edit from being lost', () => {
  const history = new BuilderHistory();
  for(let i=0;i<30;i++) history.record('one',blocks(String(i)));
  let current=blocks('last'), undos=0;
  while(history.canUndo('one')){ current=history.undo('one',current); undos++; }
  assert.equal(undos,20);
  assert.equal(history.redo('one',blocks('X'.repeat(2*1024*1024))),undefined);
  assert.equal(history.canRedo('one'),true);
  history.reset();
  assert.equal(history.canRedo('one'),false);
});
