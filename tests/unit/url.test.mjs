import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveReference, isBareSpecifier, combineAxios} from '../../src/core/url/index.js';

test('fragments stay with navigation and different query strings remain distinct', () => {
  const base='https://fixture.invalid/a/page.html';
  for (const path of ['x?z=B&z=A&q=%2f','x?z=A&z=B&q=%2F','x/','x']) {
    const url=resolveReference(path+'#view',base);
    assert.equal(url.requestUrl,'https://fixture.invalid/a/'+path);
    assert.equal(url.resolvedUrl,url.requestUrl+'#view');
  }
  assert.equal(resolveReference('mailto:help@example.invalid',base).requestUrl,null);
  assert.equal(resolveReference('x',null).resolvedUrl,null);
  assert.ok(isBareSpecifier('@app/items'));
  assert.ok(!isBareSpecifier('../items.mjs'));
  assert.equal(combineAxios('/root/', '/child'),'/root/child');
});
