'use client';

import { ChevronDown, FileSpreadsheet, Printer } from 'lucide-react';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@medicore/ui';
import { exportToCsv } from '@/lib/export-csv';
import { useAuth } from '@/hooks/use-auth';
import { useBranches } from '@/hooks/use-branches';
import { useBranchFilter } from '@/hooks/use-branch-filter';
import { moneyAmount } from '@/lib/whole-amount';
import { apiFetch } from '@/lib/api-client';
import { getTheme, storedThemeId } from '@/lib/themes';

type Cell = string | number | null | undefined;

interface ReportButtonProps {
  /** Show Print, Download PDF and Export CSV as three buttons instead of one menu. */
  split?: boolean;
  /** Heading of the printed report and the base of the file name. */
  title: string;
  /** One object per row; the keys of the first row are the column headings. */
  rows: Array<Record<string, Cell>>;
  /** The period the rows cover (shown top right), e.g. "All dates" or "2026-11-01 to 2026-11-30". */
  subtitle?: string;
  /** Report-specific lines shown top left, like "Status: Active" (the filters that were applied). */
  info?: string[];
  /** Extra label/value pairs printed above the table, e.g. the overview totals. */
  /** Or a function of the rows being printed, for boxes that must agree with the table (e.g. totals of its columns). */
  summary?: Array<[string, Cell]> | ((rows: Array<Record<string, Cell>>) => Array<[string, Cell]> | undefined);
  disabled?: boolean;
  /** Columns to add up: a Total row is added under the table (in the file and the printout). */
  totalColumns?: string[];
  /** Called to get the rows when they need to be fetched at click time (e.g. a paged list). */
  getRows?: () => Promise<Array<Record<string, Cell>>>;
  /** Printout only: column headings to group the rows by, outer first (e.g. City then Territory), with a heading and a subtotal per group (those columns are not printed). */
  groupBy?: string[];
  /** Headings of the columns switched off in the list's Columns menu (see useHiddenColumns): left out of the file and the printout. */
  hiddenColumns?: string[];
}

const esc = (v: Cell) =>
  String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Opens the report in a print-ready tab: the browser's Print dialog offers "Save as PDF". */
const toNumber = (v: Cell): number => (typeof v === 'number' ? v : Number(String(v ?? '').replace(/,/g, '')) || 0);

/** The "Total" row for the chosen columns, formatted like the column it adds up (whole with commas for amounts, two decimals for other decimal columns). */
function totalsRow(rows: Array<Record<string, Cell>>, columns: string[] | undefined): Record<string, Cell> | null {
  if (!columns?.length || rows.length === 0) return null;
  const heads = Object.keys(rows[0]);
  const row: Record<string, Cell> = {};
  const hasDecimals = (h: string) => rows.some((r) => typeof r[h] === 'string' && /\.\d/.test(r[h] as string));
  // A column left blank throughout (e.g. no interest paid) still totals as 0.00 when its neighbours show cents.
  const anyDecimals = columns.some(hasDecimals);
  heads.forEach((h, i) => {
    if (columns.includes(h)) {
      const sum = Math.round(rows.reduce((n, r) => n + toNumber(r[h]), 0) * 100) / 100;
      const decimals = hasDecimals(h) || (anyDecimals && rows.every((r) => r[h] === '' || r[h] === null || r[h] === undefined));
      const isAmountText = !hasDecimals(h) && rows.some((r) => typeof r[h] === 'string' && /^-?[\d,]+$/.test(r[h] as string));
      row[h] = isAmountText ? moneyAmount(sum) : decimals ? sum.toFixed(2) : sum;
    } else row[h] = i === 0 ? 'Total' : '';
  });
  return row;
}

function printReport(
  win: Window,
  title: string,
  header: { business: string; period: string; branch: string; info: string[]; preparedBy: string; logo?: string | null },
  summary: Array<[string, Cell]> | undefined,
  rows: Array<Record<string, Cell>>,
  total: Record<string, Cell> | null,
  groupBy?: string[],
  totalColumns?: string[],
) {
  // Downloaded PDFs follow the chosen theme; the default theme keeps the original black-and-grey look.
  const theme = getTheme(storedThemeId());
  const [c50, , c200, , , , c600, , c800] = theme.scale;
  const accent = theme.id === 'indigo' ? { rule: '#000', head: '#f3f4f6', headText: '#111', box: '#ccc', sub: '#999' } : { rule: c600, head: c50, headText: c800, box: c200, sub: c600 };
  const printDate = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Karachi' }).replace(/ /g, '-');
  const heads = Object.keys(rows[0] ?? {}).filter((h) => !groupBy?.includes(h));
  const numeric = (v: Cell) => typeof v === 'number' || (typeof v === 'string' && /^-?[\d,]+(\.\d+)?%?$/.test(v.trim()));
  // Whole numbers print with commas (116,407); decimals (a quantity like 2.5) and text are left as they are.
  const show = (v: Cell) => esc(typeof v === 'number' && Number.isInteger(v) ? v.toLocaleString('en-US') : v);
  // A column is right-aligned (header and every cell) when everything filled in it is a number; blank cells don't count.
  const numericColumns = new Set(
    heads.filter((h) => {
      // A column that is added up in the Total row is a number column even when every cell in it is blank.
      if (total && numeric(total[h])) return true;
      const filled = rows.map((r) => r[h]).filter((v) => v !== '' && v !== null && v !== undefined);
      return filled.length > 0 && filled.every(numeric);
    }),
  );
  const rowHtml = (r: Record<string, Cell>) => `<tr>${heads.map((h) => `<td${numericColumns.has(h) ? ' class="n"' : ''}>${show(r[h])}</td>`).join('')}</tr>`;
  // Grouped: a heading per group (outer first), its rows or inner groups, then a subtotal row; groups in name order, blank last.
  const build = (part: Array<Record<string, Cell>>, levels: string[], depth: number): string => {
    if (levels.length === 0) return part.map(rowHtml).join('');
    const [col, ...rest] = levels;
    const groups = new Map<string, Array<Record<string, Cell>>>();
    for (const r of part) {
      const k = String(r[col] ?? '').trim();
      groups.set(k, [...(groups.get(k) ?? []), r]);
    }
    const names = [...groups.keys()].sort((x, y) => (x === '' ? 1 : y === '' ? -1 : x.localeCompare(y)));
    return names
      .map((k) => {
        const rowsOf = groups.get(k)!;
        const label = k || `No ${col.toLowerCase()}`;
        const sub = totalsRow(rowsOf, totalColumns);
        const subHtml = sub
          ? `<tr class="gs">${heads.map((h, i) => `<td${numericColumns.has(h) ? ' class="n"' : ''}>${i === 0 ? esc(`${label} total`) : show(sub[h])}</td>`).join('')}</tr>`
          : '';
        return `<tr class="gh${depth}"><td colspan="${heads.length}">${esc(label)}</td></tr>${build(rowsOf, rest, depth + 1)}${subHtml}`;
      })
      .join('');
  };
  const bodyRows = groupBy?.length ? build(rows, groupBy, 0) : rows.map(rowHtml).join('');
  win.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>
    body{font:12px/1.4 system-ui,sans-serif;margin:12px 24px 24px;color:#111}
    /* Logo top-left, the name and title centred in the space left of it (mirrored on the right so they stay centred). */
    .hd{display:grid;grid-template-columns:130px 1fr 130px;align-items:center;margin-bottom:8px}.hd img{max-width:130px;max-height:64px;object-fit:contain;justify-self:start}
    .biz{text-align:center;font-size:26px;margin:0;color:${accent.rule}}.ttl{text-align:center;font-size:18px;margin:2px 0 0}
    .meta{display:flex;justify-content:space-between;gap:24px;font-size:13px;padding-bottom:8px;border-bottom:3px solid ${accent.rule};margin-bottom:14px}
    .meta .r{text-align:right}
    @page{size:A4;@bottom-right{content:"Page " counter(page) " of " counter(pages);font-size:10px;color:#555}}
    /* Pinned to the bottom of every printed page (a fixed element repeats per page in every browser). */
    .pf{position:fixed;left:0;right:0;bottom:0;display:flex;justify-content:space-between;gap:16px;border-top:1px solid #999;padding-top:4px;font-size:10px;color:#333;background:#fff}
    .pf span:last-child{min-width:70px}
    .sum{display:flex;flex-wrap:wrap;justify-content:center;gap:8px;margin-bottom:12px}.sum div{border:1px solid ${accent.box};border-radius:4px;padding:6px 10px}
    .sum b{display:block;font-size:14px}.sum span{font-size:10px;text-transform:uppercase;color:#555}
    table{border-collapse:collapse;width:100%}th,td{border-bottom:1px solid #ddd;padding:4px 6px;text-align:left;vertical-align:top}
    .gh0 td{font-weight:700;font-size:13px;text-transform:uppercase;padding-top:12px;border-bottom:1px solid ${accent.sub}}.gh1 td{font-weight:700;padding-top:8px;padding-left:16px}.gs td{font-weight:700;border-top:1px solid ${accent.sub}}
    tfoot td{font-weight:700;border-top:2px solid ${accent.sub};border-bottom:none}
    th{background:${accent.head};color:${accent.headText};font-size:11px}td.n,th.n{text-align:right;padding-left:18px}tr{break-inside:avoid}thead{display:table-header-group}
    .foot{margin-top:10px;color:#777;font-size:10px}@media print{body{margin:4mm 10mm 18mm}}
  </style></head><body>
    <div class="hd"><div>${header.logo ? `<img src="${esc(header.logo)}" alt="">` : ''}</div><div><h1 class="biz">${esc(header.business)}</h1>
    <h2 class="ttl">${esc(title)}</h2></div><div></div></div>
    <div class="meta">
      <div>${header.info.map((l) => `<div>${esc(l)}</div>`).join('')}</div>
      <div class="r"><div>${esc(header.period)}</div><div>${esc(header.branch)}</div></div>
    </div>
    ${summary?.length ? `<div class="sum">${summary.map(([k, v]) => `<div><span>${esc(k)}</span><b>${show(v)}</b></div>`).join('')}</div>` : ''}
    <table><thead><tr>${heads.map((h) => `<th${numericColumns.has(h) ? ' class="n"' : ''}>${esc(h)}</th>`).join('')}</tr></thead>
    <tbody>${bodyRows}</tbody>${total ? `<tfoot><tr>${heads.map((h) => `<td${numericColumns.has(h) || numeric(total[h]) ? ' class="n"' : ''}>${show(total[h])}</td>`).join('')}</tr></tfoot>` : ''}</table>
    <div class="foot">${rows.length} row${rows.length === 1 ? '' : 's'} · Generated ${new Date().toLocaleString()}</div>
    <div class="pf"><span>${header.preparedBy ? `Prepared By: ${esc(header.preparedBy)}` : ''}</span><span>Print Date: ${esc(printDate)}</span><span></span></div>
    <script>window.onload=function(){window.print()}</script>
  </body></html>`);
  win.document.close();
}

/** "Download Report": the rows as an Excel/CSV file or a printable PDF. */
export function ReportButton({ title, rows, subtitle, info, summary, disabled, getRows, totalColumns, groupBy, split, hiddenColumns }: ReportButtonProps) {
  const { user } = useAuth();
  const { branches } = useBranches();
  const { branchId } = useBranchFilter();
  const load = async () => (getRows ? getRows() : rows);
  // Hidden columns are matched by heading, ignoring case; grouping columns stay (the printout uses them for its group headings).
  const hidden = new Set((hiddenColumns ?? []).map((h) => h.trim().toLowerCase()));
  const visible = (data: Array<Record<string, Cell>>) =>
    hidden.size === 0
      ? data
      : data.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !hidden.has(k.trim().toLowerCase()) || groupBy?.includes(k))));
  const toCsv = async () => {
    const data = visible(await load());
    const total = totalsRow(data, totalColumns);
    exportToCsv(
      `${slug(title)}.csv`,
      [...data, ...(total ? [total] : [])].map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v ?? '']))),
    );
  };
  const toPdf = async () => {
    // Opened first, while the click still counts, because fetching the rows and the logo below can take a moment.
    const win = window.open('', '_blank');
    if (!win) return;
    const all = await load().catch((e) => { win.close(); throw e; });
    if (!all.length) { win.close(); return; }
    const data = visible(all);
    // The company logo; a report prints without one if it cannot be fetched.
    const logo = await apiFetch<{ dataUrl: string | null }>('/company-logo').then((r) => r.dataUrl, () => null);
    const header = {
      logo,
      business: user?.tenantName ?? '',
      period: subtitle ?? `As of ${new Date().toLocaleDateString('en-GB')}`,
      branch: branchId ? (branches.find((b) => b.id === branchId)?.name ?? '') : 'All branches',
      info: info ?? [],
      preparedBy: user?.username ?? '',
    };
    // The summary boxes see every column, so totals of a hidden column still print above the table.
    printReport(win, title, header, typeof summary === 'function' ? summary(all) : summary, data, totalsRow(data, totalColumns), groupBy, totalColumns);
  };
  if (split) {
    return (
      <>
        <Button variant="outline" onClick={() => window.print()}>Print</Button>
        <Button variant="outline" disabled={disabled} onClick={toPdf}>Download PDF</Button>
        <Button disabled={disabled} onClick={toCsv}>Export CSV</Button>
      </>
    );
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" disabled={disabled || (!getRows && rows.length === 0)}>
          Download report
          <ChevronDown className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={toCsv}>
          <FileSpreadsheet className="mr-2 h-4 w-4" />
          Excel / CSV
        </DropdownMenuItem>
        <DropdownMenuItem onClick={toPdf}>
          <Printer className="mr-2 h-4 w-4" />
          Print / PDF
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
