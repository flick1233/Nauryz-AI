import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
const source = fs.readFileSync('app/page.tsx','utf8');
const css = fs.readFileSync('app/globals.css','utf8');
const compile = source => ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;
const copy = {exports:{}};
vm.runInNewContext(compile(fs.readFileSync('lib/workspace-copy.ts','utf8')),copy);
const dict = copy.exports.WORKSPACE_COPY;
assert.deepEqual(Object.keys(dict.ru),Object.keys(dict.kk));
for(const lang of ['ru','kk']) {
  // titlePre is intentionally empty in Kazakh ("Береке сау құстан басталады").
  for(const [key,value] of Object.entries(dict[lang])) if(key!=='titlePre') assert.ok(typeof value === 'string' ? value.length : value.every(x=>x.length),lang+':'+key);
  const state = {lang, isLoading:false, activeChatId:'active', messages:[], chats:[{id:'active',messages:[]}], sent:[], sendMessage:text=>state.sent.push(text), setMessages:value=>state.messages=value, setChats:fn=>state.chats=fn(state.chats), Date};
  vm.createContext(state);
  const handler=source.slice(source.indexOf('  const askQuickQuestion ='),source.indexOf('  const isEmpty ='));
  vm.runInContext(compile(handler+'\nglobalThis.ask=askQuickQuestion;'),state);
  state.ask({id:'lame',text:'Russian question',textKk:'Kazakh question'});
  assert.equal(state.sent[0],lang==='kk'?'Kazakh question':'Russian question');
  state.ask({id:'feed',text:'Russian calculator',textKk:'Kazakh calculator'});
  assert.equal(state.sent.length,1,'calculator must stay local');
  assert.equal(state.messages[0].content,lang==='kk'?'Kazakh calculator':'Russian calculator');
  assert.equal(state.messages[1].isCalcCard,true);
  state.isLoading=true; state.ask({id:'lame',text:'Blocked'}); assert.equal(state.sent.length,1);
}
const box={}; vm.createContext(box);
vm.runInContext(compile(source.slice(source.indexOf('const FEED_NORMS'),source.indexOf('function fmtRu'))+'\nglobalThis.range=feedCalcRange;'),box);
assert.equal(box.range('chicken','broiler',7,'days').min,15);
assert.equal(box.range('chicken','layer',30,'weeks').max,125);
assert.equal(box.range('chicken','layer',8,'weeks').min,30);
assert.equal(box.range('quail','egg',60,'days').max,30);
assert.equal(box.range('goose',undefined,5,'days').min,30);
assert.equal(box.range('turkey',undefined,52,'weeks').max,350);
assert.ok(source.includes('aria-label={design.question}'));
assert.ok(source.includes('role="dialog" aria-modal="true"'));
assert.ok(source.includes("event.key === 'Escape'"));
assert.ok(source.includes("event.key !== 'Tab'"));
const start = fs.readFileSync('app/start-screen.tsx','utf8');
assert.ok(source.includes('suggestions={SUGGESTIONS}')&&start.includes('suggestions.slice(0, 4)')&&start.includes('suggestions.slice(4)'));
assert.equal((source.match(/{ id: '[a-z]+', emoji: '[^']+', text: /g)||[]).length,8);
assert.ok(css.includes('prefers-reduced-motion'));
assert.doesNotMatch(fs.readFileSync('app/globals.css','utf8'),/https?:\/\//);
function luminance(hex){return hex.match(/[a-f\d]{2}/gi).map(x=>parseInt(x,16)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((s,x,i)=>s+x*[.2126,.7152,.0722][i],0);}
for(const [fg,bg] of [['1c3028','f6f8f4'],['c1d3be','173b2f'],['596f5d','ffffff'],['465b28','f0f4e3']]) {
  const a=luminance(fg),b=luminance(bg),ratio=(Math.max(a,b)+.05)/(Math.min(a,b)+.05);
  assert.ok(ratio>=4.5,`contrast ${fg}/${bg}: ${ratio}`);
}
console.log('PASS: RU/KK design copy and actual quick-action localization, local calculator formulas, loading guard, named input, dialog semantics/keyboard, eight topics, offline fonts, reduced motion and primary text contrast >=4.5. No network/key.');
