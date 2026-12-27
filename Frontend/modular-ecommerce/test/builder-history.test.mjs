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

test('large pictures survive undo, redo, literal markers and repeated edits', () => {
  const history = new BuilderHistory();
  const url = 'data:image/png;base64,' + 'A'.repeat(6 * 1024 * 1024);
  const page = i => [...blocks(url), ...blocks(url), ...blocks('~0'), ...blocks('~~' + i)];
  assert.equal(history.canRecord(page(0)), true);
  for (let i=0; i<5; i++) history.record('one',page(i));
  for (let i=5; i>0; i--) assert.deepEqual(history.undo('one',page(i)),page(i-1));
  assert.deepEqual(history.redo('one',page(0)),page(1));
});

test('distinct images evict the oldest snapshot and oversized redo stays safe', () => {
  const history = new BuilderHistory();
  const picture = (letter, size=6) => 'data:image/png;base64,' + letter.repeat(size * 1024 * 1024);
  for (const key of ['A','B','C']) history.record(key,blocks(picture(key)));
  assert.equal(history.canUndo('A'),false);
  assert.equal(history.canUndo('B'),true);
  assert.equal(history.canRecord(blocks(picture('D',17))),false);
  assert.equal(history.undo('C',blocks(picture('D',17))),undefined);
  assert.deepEqual(history.undo('C',blocks('removed')),blocks(picture('C')));
  assert.deepEqual(history.redo('C',blocks(picture('C'))),blocks('removed'));
  history.reset();
  assert.equal(history.canUndo('B'),false);
});

test('typing keeps the same undo entry at the exact coalescing deadline and extends it', () => {
  const history = new BuilderHistory();
  history.record('one', blocks('initial'), 'text', 1_000);
  history.record('one', blocks('first'), 'text', 1_650);
  history.record('one', blocks('second'), 'text', 2_300);
  history.record('one', blocks('third'), 'text', 2_951);
  assert.deepEqual(history.undo('one', blocks('fourth')), blocks('third'));
  assert.deepEqual(history.undo('one', blocks('third')), blocks('initial'));
  assert.equal(history.canUndo('one'), false);
});

test('an oversized edit invalidates only its page, and reset clears undo and redo', () => {
  const history = new BuilderHistory();
  history.record('one', blocks('one'));
  history.record('two', blocks('two'));
  history.record('three', blocks('three'));
  assert.deepEqual(history.undo('three', blocks('changed')), blocks('three'));
  history.record('one', blocks('X'.repeat(2 * 1024 * 1024)));
  assert.equal(history.canUndo('one'), false);
  assert.equal(history.canUndo('two'), true);
  assert.equal(history.canRedo('three'), true);
  assert.equal(history.undo('missing', blocks('untouched')), undefined);
  history.reset();
  for (const page of ['one', 'two', 'three', undefined]) {
    assert.equal(history.canUndo(page), false);
    assert.equal(history.canRedo(page), false);
  }
});

test('the byte budget evicts the globally oldest snapshot across undo and redo', () => {
  const history = new BuilderHistory();
  const large = value => blocks(value.repeat(700_000));
  history.record('one', large('a'));
  history.record('two', large('b'));
  assert.deepEqual(history.undo('two', large('c')), large('b'));
  history.record('three', large('d'));
  assert.equal(history.canUndo('one'), false);
  assert.equal(history.canUndo('three'), true);
  assert.deepEqual(history.redo('two', large('b')), large('c'));
});

test('snapshots exactly at the text and image budgets can still be undone', () => {
  const emptyBytes = new Blob([JSON.stringify(blocks(''))]).size;
  const prefix = 'data:image/png;base64,';
  const atLimit = [
    blocks('a'.repeat(2 * 1024 * 1024 - emptyBytes)),
    blocks(prefix + 'A'.repeat(16 * 1024 * 1024 - prefix.length)),
  ];
  for (const snapshot of atLimit) {
    const history = new BuilderHistory();
    history.record('one', snapshot);
    assert.deepEqual(history.undo('one', blocks('current')), snapshot);
  }
});

test('budget eviction can remove the oldest redo snapshot even when no past entry remains', () => {
  const history = new BuilderHistory();
  history.record('one', blocks('one'));
  history.record('two', blocks('two'));
  const firstRedo = blocks('a'.repeat(1_100_000));
  const secondRedo = blocks('b'.repeat(1_100_000));
  assert.deepEqual(history.undo('two', firstRedo), blocks('two'));
  assert.deepEqual(history.undo('one', secondRedo), blocks('one'));
  assert.equal(history.canRedo('two'), false);
  assert.deepEqual(history.redo('one', blocks('one')), secondRedo);
});

test('the entry limit counts redo entries as well as undo entries across pages', () => {
  const history = new BuilderHistory();
  history.record('redo-page', blocks('previous'));
  assert.deepEqual(history.undo('redo-page', blocks('redo')), blocks('previous'));
  for (let index = 0; index < 19; index++) history.record('page-' + index, blocks(String(index)));
  assert.equal(history.canRedo('redo-page'), true);
  history.record('page-19', blocks('last'));
  assert.equal(history.canRedo('redo-page'), false);
  for (let index = 0; index < 20; index++) assert.equal(history.canUndo('page-' + index), true);
});
