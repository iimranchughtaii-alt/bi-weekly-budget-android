import React, { useEffect, useMemo, useState } from 'react';
import defaultStore from './budget-data.json';

interface ExpenseLedgerEntry { id: string; date: string; description: string; amount: number; payDate?: string; }
interface IncomeItem { id: string; name: string; payDate?: string; amount: number; }
interface ExpenseItem { id: string; name: string; dueDate: string; amount: number; paid: boolean; category?: string; entries?: ExpenseLedgerEntry[]; }
interface AppSettings { theme?: 'light' | 'dark'; decimals?: 0 | 2; firstPayDay?: string; secondPayDay?: string; payDateScope?: 'all' | 'first' | 'second'; includeSharedDueDates?: boolean; }
interface Cycle {
  id: string;
  title: string;
  cycleDate: string;
  monthKey?: string;
  currency: string;
  incomes: IncomeItem[];
  expenses: ExpenseItem[];
}
interface Store {
  activeCycleId: string;
  cycles: Cycle[];
  settings?: AppSettings;
}

const KEY = 'biweekly_budget_apk_store_v2';

const parseTokens = (val?: string) =>
  (val || '').split(/[&,/\s]+/).map((t) => t.trim()).filter(Boolean);

const ledgerTotal = (item: ExpenseItem) =>
  item.entries && item.entries.length > 0
    ? item.entries.reduce((s, e) => s + (Number(e.amount) || 0), 0)
    : Number(item.amount) || 0;

export default function App() {
  const [store, setStore] = useState<Store>(() => {
    try {
      const saved = localStorage.getItem(KEY);
      return saved ? (JSON.parse(saved) as Store) : (defaultStore as Store);
    } catch {
      return defaultStore as Store;
    }
  });
  const [tab, setTab] = useState<'overview' | 'expenses' | 'income' | 'records' | 'settings'>('overview');
  const [savedOk, setSavedOk] = useState(false);
  const [newExpName, setNewExpName] = useState('');
  const [newExpDue, setNewExpDue] = useState<string | null>(null);
  const [newExpAmt, setNewExpAmt] = useState('');
  const [openLedgerId, setOpenLedgerId] = useState<string | null>(null);
  const [entDesc, setEntDesc] = useState('');
  const [entAmt, setEntAmt] = useState('');

  const persistNow = (nextStore: Store) => {
    try {
      localStorage.setItem(KEY, JSON.stringify(nextStore));
    } catch {
      // ignore storage quota
    }
  };

  useEffect(() => {
    persistNow(store);
  }, [store]);

  const handleManualSave = () => {
    persistNow(store);
    setSavedOk(true);
    setTimeout(() => setSavedOk(false), 1800);
  };

  const cycle = store.cycles.find((c) => c.id === store.activeCycleId) || store.cycles[0];
  const settings = {
    theme: 'light' as const,
    decimals: 0 as const,
    firstPayDay: '7',
    secondPayDay: '22',
    payDateScope: 'all' as const,
    includeSharedDueDates: true,
    ...(store.settings || {}),
  };

  const first = (settings.firstPayDay || '7').trim();
  const second = (settings.secondPayDay || '22').trim();

  const updateCycle = (next: Cycle) => {
    setStore((prev) => ({
      ...prev,
      cycles: prev.cycles.map((c) => (c.id === cycle.id ? next : c)),
    }));
  };

  const setScope = (payDateScope: 'all' | 'first' | 'second') => {
    setStore((prev) => ({
      ...prev,
      settings: { ...settings, payDateScope },
    }));
  };

  const totals = useMemo(() => {
    const includeShared = settings.includeSharedDueDates !== false;
    const matchesInc = (payDate: string | undefined, scope: 'all' | 'first' | 'second') => {
      if (scope === 'all') return true;
      const tokens = parseTokens(payDate);
      if (tokens.length === 0) return true;
      return tokens.includes(scope === 'first' ? first : second);
    };
    const scopedIncomes = cycle.incomes.filter((i) => matchesInc(i.payDate, settings.payDateScope));
    const scopedExpenses = cycle.expenses.filter((e) => {
      if (settings.payDateScope === 'all') return true;
      const tokens = parseTokens(e.dueDate);
      const target = settings.payDateScope === 'first' ? first : second;
      return includeShared ? tokens.includes(target) : tokens.length === 1 && tokens[0] === target;
    });
    const income = scopedIncomes.reduce((s, x) => s + (Number(x.amount) || 0), 0);
    const expenses = scopedExpenses.reduce((s, x) => s + ledgerTotal(x), 0);

    const firstInc = cycle.incomes.filter((i) => matchesInc(i.payDate, 'first')).reduce((s, x) => s + (Number(x.amount) || 0), 0);
    const secondInc = cycle.incomes.filter((i) => matchesInc(i.payDate, 'second')).reduce((s, x) => s + (Number(x.amount) || 0), 0);

    let firstOwn = 0;
    let secondOwn = 0;
    let combined = 0;
    for (const e of cycle.expenses) {
      const amt = ledgerTotal(e);
      const tokens = parseTokens(e.dueDate);
      const hasFirst = tokens.includes(first);
      const hasSecond = tokens.includes(second);
      if (hasFirst && hasSecond) combined += amt;
      else if (hasFirst) firstOwn += amt;
      else if (hasSecond) secondOwn += amt;
    }
    const firstExp = firstOwn + (includeShared ? combined : 0);
    const secondExp = secondOwn + (includeShared ? combined : 0);

    return {
      scopedExpenses,
      income,
      expenses,
      balance: income - expenses,
      firstInc,
      firstExp,
      firstBal: firstInc - firstExp,
      secondInc,
      secondExp,
      secondBal: secondInc - secondExp,
      combined,
    };
  }, [cycle, first, second, settings.payDateScope, settings.includeSharedDueDates]);

  const effectiveNewDue =
    newExpDue !== null
      ? newExpDue
      : settings.payDateScope === 'second'
        ? second
        : first;

  const handleAddExpense = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Math.max(0, Number(newExpAmt) || 0);
    const name = newExpName.trim() || 'New Expense Item';
    const newItem: ExpenseItem = {
      id: `exp-${Date.now()}`,
      name,
      dueDate: effectiveNewDue,
      amount: amt,
      paid: false,
      category: 'Other',
      entries: amt > 0 ? [{ id: `ent-${Date.now()}`, date: cycle.cycleDate, description: `${name} entry`, amount: amt, payDate: effectiveNewDue }] : [],
    };
    const tokens = parseTokens(effectiveNewDue);
    let nextScope = settings.payDateScope;
    if (settings.payDateScope === 'first' && !tokens.includes(first)) {
      nextScope = tokens.includes(second) ? 'second' : 'all';
    } else if (settings.payDateScope === 'second' && !tokens.includes(second)) {
      nextScope = tokens.includes(first) ? 'first' : 'all';
    }
    setStore((prev) => ({
      ...prev,
      cycles: prev.cycles.map((c) =>
        c.id === cycle.id ? { ...c, expenses: [newItem, ...c.expenses] } : c
      ),
      settings: { ...settings, payDateScope: nextScope },
    }));
    setNewExpName('');
    setNewExpAmt('');
    setNewExpDue(null);
    setOpenLedgerId(newItem.id);
  };

  const addEntryToExpense = (expId: string, e: React.FormEvent) => {
    e.preventDefault();
    const amt = Math.max(0, Number(entAmt) || 0);
    const desc = entDesc.trim() || 'Expense detail';
    const nextExpenses = cycle.expenses.map((exp) => {
      if (exp.id !== expId) return exp;
      const nextEntries = [
        ...(exp.entries || []),
        { id: `ent-${Date.now()}`, date: cycle.cycleDate, description: desc, amount: amt, payDate: exp.dueDate },
      ];
      return {
        ...exp,
        entries: nextEntries,
        amount: nextEntries.reduce((s, x) => s + (Number(x.amount) || 0), 0),
      };
    });
    updateCycle({ ...cycle, expenses: nextExpenses });
    setEntDesc('');
    setEntAmt('');
  };

  const fmt = (n: number) =>
    `${cycle.currency} ${n.toLocaleString('en-US', {
      minimumFractionDigits: settings.decimals || 0,
      maximumFractionDigits: settings.decimals || 0,
    })}`;

  const allMonthsTotals = useMemo(() => {
    const inc = store.cycles.reduce((s, c) => s + c.incomes.reduce((a, b) => a + (Number(b.amount) || 0), 0), 0);
    const exp = store.cycles.reduce((s, c) => s + c.expenses.reduce((a, b) => a + ledgerTotal(b), 0), 0);
    return { inc, exp, bal: inc - exp };
  }, [store.cycles]);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 pb-20">
      <header className="fixed top-0 inset-x-0 z-30 bg-[#0B7A4B] text-white px-4 py-3 shadow-sm">
        <div className="flex items-center justify-between gap-2 max-w-2xl mx-auto">
          <div>
            <h1 className="text-base font-bold tracking-tight">{cycle.title}</h1>
            <p className="text-xs text-emerald-100">{cycle.cycleDate} · {fmt(totals.balance)}</p>
          </div>
          <button
            type="button"
            onClick={handleManualSave}
            className="px-3.5 py-1.5 rounded-lg bg-white text-[#0B7A4B] hover:bg-emerald-50 text-xs font-bold shadow-xs shrink-0"
          >
            {savedOk ? 'Saved ✓' : 'Save'}
          </button>
        </div>
      </header>

      <main className="pt-[72px] p-4 space-y-4 max-w-2xl mx-auto">
        <div className="grid grid-cols-3 gap-1 p-1 bg-slate-200/80 rounded-xl text-xs font-semibold">
          <button
            type="button"
            onClick={() => setScope('all')}
            className={`py-2 rounded-lg ${settings.payDateScope === 'all' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}
          >
            All ({first}+{second})
          </button>
          <button
            type="button"
            onClick={() => setScope('first')}
            className={`py-2 rounded-lg ${settings.payDateScope === 'first' ? 'bg-[#0B7A4B] text-white shadow-sm' : 'text-slate-600'}`}
          >
            {first}th Budget
          </button>
          <button
            type="button"
            onClick={() => setScope('second')}
            className={`py-2 rounded-lg ${settings.payDateScope === 'second' ? 'bg-[#0B7A4B] text-white shadow-sm' : 'text-slate-600'}`}
          >
            {second}nd Budget
          </button>
        </div>

        {tab === 'overview' && (
          <>
            <section className="bg-white rounded-xl border border-slate-200 p-4 space-y-2.5">
              <h2 className="text-sm font-bold text-slate-900">
                {settings.payDateScope === 'first'
                  ? `${first}th Salary Budget`
                  : settings.payDateScope === 'second'
                    ? `${second}nd Salary Budget`
                    : `Full Month (${first}th + ${second}nd)`}
              </h2>
              <div className="flex justify-between text-sm">
                <span className="text-slate-600">Salary Income</span>
                <span className="font-semibold tabular-nums">{fmt(totals.income)}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-slate-600">Budget Expenses</span>
                <span className="font-semibold tabular-nums">{fmt(totals.expenses)}</span>
              </div>
              <div className="pt-2 border-t border-slate-200 flex justify-between text-sm font-bold text-emerald-700">
                <span>Cash Balance</span>
                <span className="tabular-nums">{fmt(totals.balance)}</span>
              </div>
            </section>

            <section className="bg-white rounded-xl border border-slate-200 p-4 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <button type="button" onClick={() => setScope('first')} className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-left space-y-1">
                  <div className="font-semibold text-slate-700">{first}th Budget</div>
                  <div className="flex justify-between text-slate-500"><span>Salary</span><span>{fmt(totals.firstInc)}</span></div>
                  <div className="flex justify-between text-slate-500"><span>Bills</span><span>{fmt(totals.firstExp)}</span></div>
                  <div className="flex justify-between font-bold text-emerald-700 pt-1 border-t border-slate-200"><span>Bal</span><span>{fmt(totals.firstBal)}</span></div>
                </button>
                <button type="button" onClick={() => setScope('second')} className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-left space-y-1">
                  <div className="font-semibold text-slate-700">{second}nd Budget</div>
                  <div className="flex justify-between text-slate-500"><span>Salary</span><span>{fmt(totals.secondInc)}</span></div>
                  <div className="flex justify-between text-slate-500"><span>Bills</span><span>{fmt(totals.secondExp)}</span></div>
                  <div className="flex justify-between font-bold text-emerald-700 pt-1 border-t border-slate-200"><span>Bal</span><span>{fmt(totals.secondBal)}</span></div>
                </button>
              </div>
              <div className="px-3 py-2 rounded-lg bg-sky-50 border border-sky-200 flex justify-between">
                <span className="text-slate-700 font-medium">Combine ({first}&amp;{second} Both Salaries)</span>
                <span className="font-bold tabular-nums">{fmt(totals.combined)}</span>
              </div>
            </section>
          </>
        )}

        {tab === 'expenses' && (
          <div className="space-y-3">
            <form onSubmit={handleAddExpense} className="bg-white rounded-xl border border-slate-200 p-3 space-y-2">
              <div className="text-xs font-bold text-slate-800">Add New Expense</div>
              <input
                type="text"
                value={newExpName}
                onChange={(e) => setNewExpName(e.target.value)}
                placeholder="Expense name..."
                className="w-full border border-slate-200 rounded-lg px-3 py-2 text-xs"
              />
              <div className="grid grid-cols-3 gap-2">
                <select
                  value={effectiveNewDue}
                  onChange={(e) => setNewExpDue(e.target.value)}
                  className="border border-slate-200 rounded-lg px-2 py-2 text-xs"
                >
                  <option value={first}>{first}th Only</option>
                  <option value={second}>{second}nd Only</option>
                  <option value={`${first}&${second}`}>Combine ({first}&amp;{second})</option>
                  <option value="">Flexible</option>
                </select>
                <input
                  type="number"
                  value={newExpAmt}
                  onChange={(e) => setNewExpAmt(e.target.value)}
                  placeholder="Amount"
                  className="border border-slate-200 rounded-lg px-2 py-2 text-xs text-right"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-[#0B7A4B] text-white text-xs font-semibold py-2"
                >
                  + Add
                </button>
              </div>
            </form>

            <section className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-100">
              {totals.scopedExpenses.map((item, idx) => {
                const entries = item.entries || [];
                const isOpen = openLedgerId === item.id;
                const total = ledgerTotal(item);
                return (
                  <div key={item.id} className="p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          updateCycle({
                            ...cycle,
                            expenses: cycle.expenses.map((x) =>
                              x.id === item.id ? { ...x, paid: !x.paid } : x
                            ),
                          })
                        }
                        className={`w-6 h-6 rounded border text-xs font-bold shrink-0 ${item.paid ? 'bg-[#0B7A4B] border-[#0B7A4B] text-white' : 'border-slate-300 text-transparent'}`}
                      >
                        ✓
                      </button>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-slate-900 truncate">
                          {idx + 1}. {item.name}
                        </p>
                        <div className="flex items-center gap-2 mt-1">
                          <select
                            value={item.dueDate}
                            onChange={(e) =>
                              updateCycle({
                                ...cycle,
                                expenses: cycle.expenses.map((x) =>
                                  x.id === item.id ? { ...x, dueDate: e.target.value } : x
                                ),
                              })
                            }
                            className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded px-1.5 py-0.5"
                          >
                            <option value={first}>{first}th Only</option>
                            <option value={second}>{second}nd Only</option>
                            <option value={`${first}&${second}`}>Combine ({first}&amp;{second})</option>
                            <option value="">Flexible</option>
                          </select>
                          <button
                            type="button"
                            onClick={() => setOpenLedgerId(isOpen ? null : item.id)}
                            className="text-xs px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 font-semibold"
                          >
                            {isOpen ? 'Hide' : `Ledger (${entries.length})`}
                          </button>
                        </div>
                      </div>
                      <div className="text-right font-mono font-bold text-sm tabular-nums">
                        {fmt(total)}
                      </div>
                    </div>

                    {isOpen && (
                      <div className="bg-slate-50 rounded-lg p-2.5 space-y-2 border border-slate-200 text-xs">
                        {entries.map((ent) => (
                          <div key={ent.id} className="flex items-center justify-between gap-2">
                            <span className="truncate text-slate-700">{ent.date}: {ent.description}</span>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="font-mono font-semibold">{fmt(ent.amount)}</span>
                              <button
                                type="button"
                                onClick={() => {
                                  const nextEntries = entries.filter((x) => x.id !== ent.id);
                                  updateCycle({
                                    ...cycle,
                                    expenses: cycle.expenses.map((x) =>
                                      x.id === item.id
                                        ? {
                                            ...x,
                                            entries: nextEntries,
                                            amount: nextEntries.reduce((s, a) => s + a.amount, 0),
                                          }
                                        : x
                                    ),
                                  });
                                }}
                                className="text-red-500 font-bold"
                              >
                                ×
                              </button>
                            </div>
                          </div>
                        ))}
                        <form onSubmit={(e) => addEntryToExpense(item.id, e)} className="grid grid-cols-12 gap-1.5 pt-1">
                          <input
                            type="text"
                            value={entDesc}
                            onChange={(e) => setEntDesc(e.target.value)}
                            placeholder="Detail note..."
                            className="col-span-6 border border-slate-200 bg-white rounded px-2 py-1"
                          />
                          <input
                            type="number"
                            value={entAmt}
                            onChange={(e) => setEntAmt(e.target.value)}
                            placeholder="Amt"
                            className="col-span-3 border border-slate-200 bg-white rounded px-2 py-1 text-right"
                          />
                          <button type="submit" className="col-span-3 rounded bg-[#0B7A4B] text-white font-semibold">
                            + Entry
                          </button>
                        </form>
                      </div>
                    )}
                  </div>
                );
              })}
            </section>
          </div>
        )}

        {tab === 'income' && (
          <div className="space-y-3">
            {[
              { label: `${first}th Salary Income`, day: first, total: totals.firstInc, items: cycle.incomes.filter((i) => parseTokens(i.payDate).includes(first) && !parseTokens(i.payDate).includes(second)) },
              { label: `${second}nd Salary Income`, day: second, total: totals.secondInc, items: cycle.incomes.filter((i) => parseTokens(i.payDate).includes(second) && !parseTokens(i.payDate).includes(first)) },
            ].map((grp) => (
              <section key={grp.day} className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
                <div className="p-3 flex items-center justify-between bg-slate-50">
                  <div>
                    <div className="text-xs font-bold text-slate-900">{grp.label}</div>
                    <div className="text-xs text-emerald-700 font-mono">{fmt(grp.total)}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      updateCycle({
                        ...cycle,
                        incomes: [...cycle.incomes, { id: `inc-${Date.now()}`, name: `${grp.day} Income`, payDate: grp.day, amount: 0 }],
                      })
                    }
                    className="px-2.5 py-1 rounded bg-[#0B7A4B] text-white text-xs font-semibold"
                  >
                    + Add {grp.day}
                  </button>
                </div>
                {grp.items.map((item, idx) => (
                  <div key={item.id} className="p-3 flex items-center justify-between gap-2">
                    <span className="text-sm font-medium text-slate-900 truncate">{idx + 1}. {item.name}</span>
                    <input
                      type="number"
                      value={item.amount || ''}
                      onChange={(e) => {
                        const val = Number(e.target.value) || 0;
                        updateCycle({
                          ...cycle,
                          incomes: cycle.incomes.map((x) =>
                            x.id === item.id ? { ...x, amount: val } : x
                          ),
                        });
                      }}
                      className="w-28 text-right text-sm font-semibold tabular-nums border border-slate-200 rounded-lg px-2 py-1"
                      placeholder="0"
                    />
                  </div>
                ))}
              </section>
            ))}
          </div>
        )}

        {tab === 'records' && (
          <div className="space-y-3">
            <section className="bg-white rounded-xl border border-slate-200 p-4 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-900">All Months ({store.cycles.length})</h2>
                <button
                  type="button"
                  onClick={() => {
                    const nextId = `cycle-${Date.now()}`;
                    const d = new Date();
                    const dateStr = `${second.padStart(2, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${d.getFullYear()}`;
                    const cloned: Cycle = {
                      ...cycle,
                      id: nextId,
                      cycleDate: dateStr,
                      expenses: cycle.expenses.map((x) => ({ ...x, id: `exp-${Date.now()}-${Math.random()}`, paid: false, amount: 0, entries: [] })),
                    };
                    setStore((prev) => ({ ...prev, activeCycleId: nextId, cycles: [cloned, ...prev.cycles] }));
                  }}
                  className="px-2.5 py-1 rounded bg-[#0B7A4B] text-white font-semibold"
                >
                  + New Month
                </button>
              </div>
              <div className="grid grid-cols-3 gap-2 pt-1">
                <div className="p-2 rounded bg-slate-50"><div className="text-slate-500">Total Inc</div><div className="font-bold">{fmt(allMonthsTotals.inc)}</div></div>
                <div className="p-2 rounded bg-slate-50"><div className="text-slate-500">Total Exp</div><div className="font-bold">{fmt(allMonthsTotals.exp)}</div></div>
                <div className="p-2 rounded bg-emerald-50"><div className="text-emerald-800">Net Bal</div><div className="font-bold text-emerald-700">{fmt(allMonthsTotals.bal)}</div></div>
              </div>
            </section>
            <section className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-100">
              {store.cycles.map((c) => {
                const inc = c.incomes.reduce((s, i) => s + (Number(i.amount) || 0), 0);
                const exp = c.expenses.reduce((s, e) => s + ledgerTotal(e), 0);
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setStore((prev) => ({ ...prev, activeCycleId: c.id }));
                      setTab('overview');
                    }}
                    className="w-full p-3 flex items-center justify-between text-left text-xs"
                  >
                    <div>
                      <div className="font-bold text-slate-900">{c.cycleDate} · {c.title}</div>
                      <div className="text-slate-500">Inc {fmt(inc)} · Exp {fmt(exp)}</div>
                    </div>
                    <span className="font-bold text-emerald-700">{fmt(inc - exp)}</span>
                  </button>
                );
              })}
            </section>
          </div>
        )}

        {tab === 'settings' && (
          <section className="bg-white rounded-xl border border-slate-200 p-4 space-y-4">
            <h2 className="text-sm font-bold text-slate-900">Budget Settings</h2>
            <div className="space-y-3 text-sm">
              <div>
                <label className="block text-xs text-slate-500 mb-1">Budget Title</label>
                <input
                  type="text"
                  value={cycle.title}
                  onChange={(e) => updateCycle({ ...cycle, title: e.target.value })}
                  className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Currency Symbol</label>
                <input
                  type="text"
                  value={cycle.currency}
                  onChange={(e) => updateCycle({ ...cycle, currency: e.target.value })}
                  className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <button
                type="button"
                onClick={() => setStore(defaultStore as Store)}
                className="w-full py-2.5 rounded-lg border border-red-200 text-red-700 text-xs font-semibold"
              >
                Reset Budget Data to Defaults
              </button>
            </div>
          </section>
        )}
      </main>

      <nav className="fixed bottom-0 inset-x-0 bg-white border-t border-slate-200 grid grid-cols-5 h-16">
        <button onClick={() => setTab('overview')} className={`text-[11px] font-semibold ${tab === 'overview' ? 'text-[#0B7A4B]' : 'text-slate-600'}`}>
          Overview
        </button>
        <button onClick={() => setTab('expenses')} className={`text-[11px] font-semibold ${tab === 'expenses' ? 'text-[#0B7A4B]' : 'text-slate-600'}`}>
          Expenses
        </button>
        <button onClick={() => setTab('income')} className={`text-[11px] font-semibold ${tab === 'income' ? 'text-[#0B7A4B]' : 'text-slate-600'}`}>
          Income
        </button>
        <button onClick={() => setTab('records')} className={`text-[11px] font-semibold ${tab === 'records' ? 'text-[#0B7A4B]' : 'text-slate-600'}`}>
          Months
        </button>
        <button onClick={() => setTab('settings')} className={`text-[11px] font-semibold ${tab === 'settings' ? 'text-[#0B7A4B]' : 'text-slate-600'}`}>
          Settings
        </button>
      </nav>
    </div>
  );
}
