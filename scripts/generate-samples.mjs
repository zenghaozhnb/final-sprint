// Small public sample files: handy for trying the importer before preparing a real bank.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as XLSX from 'xlsx';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const output = join(root, 'public', 'samples');
mkdirSync(output, { recursive: true });

const headers = ['题型', '题干', '选项A', '选项B', '选项C', '选项D', '答案', '章节', '解析'];
const rows = [
  ['单选题', '当 x → 0 时，下列函数中与 x 是等价无穷小的是（　）', 'sin x', 'x²', '2x', '1 − cos x', 'A', '极限与无穷小', 'sin x / x 的极限为 1，因此 sin x 与 x 是等价无穷小。'],
  ['多选题', '下列函数在 x = 0 处连续的是（　）', 'sin x', 'cos x', 'e^x', '1/x', 'ABC', '连续与间断', '前三个函数在 x=0 处都有定义且极限等于函数值，1/x 在 x=0 处无定义。'],
  ['判断题', '若函数 f(x) 在 x = x0 处可导，则 f(x) 在该点一定连续。', '', '', '', '', '对', '导数与微分', '可导必连续，但连续不一定可导。'],
  ['填空题', '极限 lim(x→2) (x² − 4)/(x − 2) 的值为____。', '', '', '', '', '4', '极限与无穷小', '约去公因式后得到 x + 2，代入 x = 2 得 4。'],
  ['多选题', '设函数在闭区间 [a, b] 上连续，则下列说法正确的是（　）', '一定有最大值', '一定有最小值', '一定有导数', '可能取到介于端点函数值之间的值', 'ABD', '连续函数的性质', '闭区间上的连续函数具有最值定理和介值定理；连续性不能保证可导。'],
  ['填空题', '函数 y = x³ 在 x = 1 处的导数为____。', '', '', '', '', '3', '导数与微分', 'y′ = 3x²，代入 x = 1 得 3。'],
];

const workbook = XLSX.utils.book_new();
const sheet = XLSX.utils.aoa_to_sheet([headers, ...rows]);
sheet['!cols'] = [{ wch: 10 }, { wch: 58 }, { wch: 20 }, { wch: 20 }, { wch: 20 }, { wch: 20 }, { wch: 12 }, { wch: 20 }, { wch: 56 }];
XLSX.utils.book_append_sheet(workbook, sheet, '题目');
writeFileSync(join(output, 'sample-question-bank.xlsx'), XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }));

const csv = [headers, ...rows]
  .map((row) => row.map((cell) => (/[",\n]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell)).join(','))
  .join('\r\n');
writeFileSync(join(output, 'sample-question-bank.csv'), `\ufeff${csv}`, 'utf8');
console.log('sample files written to public/samples/');
