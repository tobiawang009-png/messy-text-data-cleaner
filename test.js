// Local tests for messy-text-data-cleaner. Starts the server on port 4317,
// calls every endpoint, asserts real responses. Exit 0 = all pass.
'use strict';
const { server, parseCSV, parseChineseAmount, parseDateFlexible } = require('./server.js');
const PORT = 4317;
let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('PASS', name); }
  else { fail++; console.log('FAIL', name, extra === undefined ? '' : JSON.stringify(extra)); }
}
async function post(path, body) {
  const r = await fetch(`http://127.0.0.1:${PORT}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { status: r.status, json: await r.json() };
}
async function main() {
  await new Promise((res) => server.listen(PORT, res));

  // --- unit: DeepSeek-drafted helpers ---
  check('csv quoted comma+newline', JSON.stringify(parseCSV('a,b\r\n"x, y","line1\nline2"\r\n')) === JSON.stringify([['a', 'b'], ['x, y', 'line1\nline2']]));
  check('csv doubled quotes', parseCSV('"a""b",c')[0][0] === 'a"b');
  check('csv BOM', parseCSV('\ufeffa,b')[0][0] === 'a');
  try { parseCSV(''); check('csv empty throws', false); } catch (e) { check('csv empty throws', e.message === 'empty csv'); }
  check('amount ¥1,234.56', parseChineseAmount('¥1,234.56') === 1234.56);
  check('amount 1.2万', parseChineseAmount('1.2万') === 12000);
  check('amount 3千', parseChineseAmount('3千') === 3000);
  check('amount 1.5亿', parseChineseAmount('1.5亿') === 150000000);
  check('amount 2,500元', parseChineseAmount('  2,500元 ') === 2500);
  check('amount garbage null', parseChineseAmount('abc') === null);
  check('date 2026年12月5日', parseDateFlexible('2026年12月5日') === '2026-12-05');
  check('date 2026/12/5', parseDateFlexible('2026/12/5') === '2026-12-05');
  check('date Dec 5, 2026', parseDateFlexible('Dec 5, 2026') === '2026-12-05');
  check('date 05 Dec 2026', parseDateFlexible('05 Dec 2026') === '2026-12-05');
  check('date Feb 30 invalid', parseDateFlexible('2026-02-30') === null);
  check('date Feb 29 leap 2024', parseDateFlexible('2024-02-29') === '2024-02-29');
  check('date Feb 29 non-leap 2026', parseDateFlexible('2026-02-29') === null);

  // --- HTTP ---
  let r = await fetch(`http://127.0.0.1:${PORT}/health`);
  check('GET /health', r.status === 200 && (await r.json()).status === 'ok');

  r = await post('/v1/clean/text', { text: 'Ｈｅｌｌｏ　世界！\u200b\u200b  多   空格 “你好”' });
  check('clean fullwidth+invisible+quotes', r.status === 200 && r.json.cleaned === 'Hello 世界! 多 空格 "你好"', r.json);
  check('clean changes reported', Array.isArray(r.json.changes) && r.json.changes.length >= 2, r.json.changes);

  r = await post('/v1/text/stats', { text: '你好世界，这是一个测试。Hello world! 这是第二句。' });
  check('stats cjk count', r.json.cjk_characters === 15, r.json); // 你好世界(4)+这是一个测试(6)+这是第二句(5)
  check('stats latin words', r.json.latin_words === 2, r.json);
  check('stats sentences', r.json.sentences === 3, r.json);
  check('stats tokens estimate', r.json.estimated_tokens > 0, r.json);

  r = await post('/v1/text/slug', { text: 'Café au Lait — Best Coffee 2026!' });
  check('slug', r.json.slug === 'cafe-au-lait-best-coffee-2026', r.json);

  r = await post('/v1/clean/record', {
    records: [
      { name: '  zhang wei ', email: 'Zhang@Example.COM ', phone: '138 0013 8000', signup_date: '2026年12月5日', amount: '1.2万' },
      { name: 'Li Na', email: 'not-an-email', phone: '(312) 555-0142', signup_date: 'Dec 5, 2026', amount: '¥1,234.56' },
      { name: 'Zhang Wei', email: 'zhang@example.com', phone: '13800138000', signup_date: '2026-12-05', amount: '12000' },
    ],
    dedupe_keys: ['email'],
  });
  check('record phone CN', r.json.records[0].phone === '+8613800138000', r.json.records[0]);
  check('record date CN', r.json.records[0].signup_date === '2026-12-05', r.json.records[0]);
  check('record amount 万', r.json.records[0].amount === 12000, r.json.records[0]);
  check('record email lowered', r.json.records[0].email === 'zhang@example.com', r.json.records[0]);
  check('record US phone kept/warned', r.json.records[1].phone === '(312) 555-0142', r.json.records[1]);
  check('record dedupe dropped 1', r.json.output_count === 2 && r.json.dropped_duplicates.length === 1, r.json);
  check('record warnings present', r.json.warnings.length >= 2, r.json.warnings);

  r = await post('/v1/convert/csv-to-json', { csv: 'Full Name,Age,City\r\n"Zhang, Wei",30,Beijing\r\nLi Na,28,Shanghai\r\n' });
  check('csv->json headers', JSON.stringify(r.json.columns) === JSON.stringify(['full_name', 'age', 'city']), r.json);
  check('csv->json quoted comma', r.json.rows[0].full_name === 'Zhang, Wei' && r.json.rows[0].age === 30, r.json.rows[0]);

  r = await post('/v1/convert/json-to-csv', { rows: [{ name: 'A, B', age: 30 }, { name: 'C "D"', age: 25 }] });
  check('json->csv escaping', r.json.csv === 'name,age\r\n"A, B",30\r\n"C ""D""",25', r.json.csv);

  r = await post('/v1/clean/text', { text: 123 });
  check('bad input 400', r.status === 400, r.status);
  r = await post('/v1/nope', {});
  check('unknown route 404', r.status === 404, r.status);

  console.log(`\n${pass} passed, ${fail} failed`);
  server.close();
  process.exit(fail ? 1 : 0);
}
main().catch((e) => { console.error(e); server.close(); process.exit(1); });
