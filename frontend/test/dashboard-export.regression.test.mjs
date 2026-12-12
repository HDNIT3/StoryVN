import { combinations } from './fixtures/combinations.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const source = fs.readFileSync(new URL('../features/admin/components/dashboard/AdminDashboardView.tsx', import.meta.url), 'utf8');
const ast = ts.createSourceFile('dashboard.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const functions = {};
let eligibility, rows;
const presentation = {};
function visit(node) {
  if (ts.isFunctionDeclaration(node) && node.name) functions[node.name.text] = node.getText(ast);
  if (ts.isVariableDeclaration(node) && node.name.getText(ast) === 'canExport') eligibility = node.initializer.getText(ast);
  if (ts.isPropertyAssignment(node) && node.name.getText(ast) === 'rows' && node.initializer.getText(ast).startsWith('Object.entries(data.kpi)')) rows = node.initializer.getText(ast);
  if (ts.isJsxSelfClosingElement(node) && node.tagName.getText(ast) === 'AdminAreaChart') for (const attribute of node.attributes.properties) {
    if (ts.isJsxAttribute(attribute) && ['valuePrefix', 'valueSuffix', 'secondaryLabel', 'colorScheme'].includes(attribute.name.getText(ast))) presentation[attribute.name.getText(ast)] = attribute.initializer.expression.getText(ast);
  }
  ts.forEachChild(node, visit);
}
visit(ast);
const logic = [
  functions.canExportDashboard || `function canExportDashboard(data, dateRange, isFetching, isError) { return ${eligibility}; }`,
  functions.dashboardKpiRows || `function dashboardKpiRows(kpi) { return ${rows.replace('data.kpi', 'kpi')}; }`,
  functions.dashboardRevenuePresentation || `function dashboardRevenuePresentation(revenueTab) { return { ${Object.entries(presentation).map(([key, expression]) => key + ': ' + expression).join(', ')} }; }`,
].join('\n');
const code = ts.transpileModule(logic, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
const api = vm.runInNewContext(code + '\n({ canExportDashboard, dashboardKpiRows, dashboardRevenuePresentation })');

test('dashboard export preserves freshness checks and nested KPI row ordering without creating files', () => {
  const actual = { eligibility: [], rows: [] };
  const range = { startDate: '2026-12-01', endDate: '2026-12-10' };
  for (const [isValid, mode, isFetching, isError, data] of combinations(
    [false, true],
    ['all', 'range'],
    [false, true],
    [false, true],
    [undefined, { range: { mode: 'all' } }, { range }, { range: { ...range, endDate: '2026-12-09' } }],
  )) actual.eligibility.push(api.canExportDashboard(data, { isValid, mode, range }, isFetching, isError));
  for (const kpi of [{}, { users: { total: 0, today: 1 }, revenue: { total: 123, growth: { current: 2, previous: -1 } } }, { empty: {}, transactions: { zero: 0, negative: -2, fractional: 1.25 } }]) actual.rows.push(api.dashboardKpiRows(kpi));
  const plain = JSON.parse(JSON.stringify(actual));
  const fixture = new URL('./fixtures/dashboard-export.json', import.meta.url);
  if (process.env.QUALITY_CAPTURE_DASHBOARD_EXPORT === '1') {
    assert.equal(fs.existsSync(fixture), false, 'The original dashboard export contract cannot be overwritten');
    fs.writeFileSync(fixture, JSON.stringify(plain, null, 2));
  }
  assert.deepEqual(plain, JSON.parse(fs.readFileSync(fixture, 'utf8')));
  assert.deepEqual(JSON.parse(JSON.stringify(api.dashboardKpiRows({ revenue: { growth: { current: 2 } } }))), [['revenue', 'growth.current', 2]]);
});

test('dashboard chart tabs preserve currency/unit labels and color schemes', () => {
  const plain = value => JSON.parse(JSON.stringify(value));
  assert.deepEqual(plain(api.dashboardRevenuePresentation('revenue')), { valuePrefix: '₫', valueSuffix: '', secondaryLabel: 'Số giao dịch', colorScheme: 'indigo' });
  assert.deepEqual(plain(api.dashboardRevenuePresentation('coins')), { valuePrefix: '', valueSuffix: ' Xu', secondaryLabel: 'Doanh thu (VND)', colorScheme: 'amber' });
  assert.deepEqual(plain(api.dashboardRevenuePresentation('transactions')), { valuePrefix: '', valueSuffix: ' GD', secondaryLabel: 'Doanh thu (VND)', colorScheme: 'emerald' });
});
