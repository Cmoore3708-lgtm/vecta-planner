import test from 'node:test';
import assert from 'node:assert/strict';
import {navigateGSFAlternator,ALTERNATOR_CATEGORY_URL} from '../../workers/repair-quotes/gsf-navigation.mjs';
function page(start,redirect){let url=start;const visits=[];return {visits,url:()=>url,goto:async target=>{visits.push(target);url=redirect||target;},getByRole:()=>({count:async()=>2})};}
test('fresh blank worker tab reaches the fixed GSF category before enforcing supplier origin',async()=>{const p=page('about:blank');await assert.rejects(navigateGSFAlternator(p,'FV65JTY'),e=>e.detail==='AMBIGUOUS_CLEAR_CONTROL');assert.deepEqual(p.visits,[ALTERNATOR_CATEGORY_URL]);});
test('external starting pages are rejected without navigation',async()=>{const p=page('https://example.com/');await assert.rejects(navigateGSFAlternator(p,'FV65JTY'),e=>e.code==='LOGIN_REQUIRED');assert.deepEqual(p.visits,[]);});
test('a redirect away from the approved supplier is still rejected',async()=>{const p=page('about:blank','https://example.com/');await assert.rejects(navigateGSFAlternator(p,'FV65JTY'),e=>e.code==='LOGIN_REQUIRED');assert.deepEqual(p.visits,[ALTERNATOR_CATEGORY_URL]);});
