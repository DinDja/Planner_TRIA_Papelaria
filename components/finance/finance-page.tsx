'use client'

import { useFinanceStore } from '@/lib/store/use-finance-store'
import type { FinancialAccount, FixedBill, Installment, Subscription, Transaction } from '@/lib/types'
import { cn } from '@/lib/utils'
import {
  ArrowDownRight,
  ArrowUpRight,
  Banknote,
  CreditCard,
  PiggyBank,
  Pencil,
  Plus,
  Repeat,
  Target,
  Trash2,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Button } from '../ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card'
import { Badge, Switch } from '../ui/primitives'
import { Dialog, DialogContent, Tab, TabList, TabPanel, Tabs } from '../ui/overlays'
import {
  AddCardDialog,
  AddFixedBillDialog,
  AddInstallmentDialog,
  AddSubscriptionDialog,
  AddTransactionDialog,
  AccountsManagerDialog,
  FinanceAccountsSetup,
  GoalDialog,
  SavingsBoxDialog,
} from './finance-dialogs'

const enter = 'animate-in fade-in slide-in-from-bottom-3 duration-500 fill-mode-both'

const formatBRL = (cents: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(cents / 100)

const currentMonthStr = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

function sameMonth(date: string, month: string) {
  return date.slice(0, 7) === month
}

function normalizeTitle(value: string) {
  return value.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR')
}

function hasRecordedCharge(
  transactions: Transaction[],
  month: string,
  title: string,
  amount: number,
  sourceId?: string,
) {
  const normalizedTitle = normalizeTitle(title)
  return transactions.some((transaction) =>
    transaction.type === 'expense' && sameMonth(transaction.date, month) &&
    (sourceId && transaction.fixedBillId === sourceId ||
      transaction.amount === amount && normalizeTitle(transaction.title) === normalizedTitle),
  )
}

function subscriptionChargesThisMonth(subscription: Subscription, month: string) {
  if (!subscription.active) return 0
  if (subscription.billingCycle === 'monthly') return 1

  const [year, monthNumber] = month.split('-').map(Number)
  const start = new Date(`${subscription.nextBilling}T12:00:00`)
  if (Number.isNaN(start.getTime())) return 0
  const firstOfMonth = new Date(year, monthNumber - 1, 1, 12)
  const lastOfMonth = new Date(year, monthNumber, 0, 12)
  if (start > lastOfMonth) return 0

  if (subscription.billingCycle === 'yearly') {
    return start.getMonth() === monthNumber - 1 ? 1 : 0
  }

  const firstOccurrence = new Date(firstOfMonth)
  firstOccurrence.setDate(firstOccurrence.getDate() + (start.getDay() - firstOccurrence.getDay() + 7) % 7)
  if (sameMonth(subscription.nextBilling, month) && firstOccurrence < start) {
    firstOccurrence.setDate(firstOccurrence.getDate() + 7)
  }
  if (firstOccurrence > lastOfMonth) return 0
  return Math.floor((lastOfMonth.getTime() - firstOccurrence.getTime()) / (7 * 24 * 60 * 60 * 1000)) + 1
}

function installmentIsDueThisMonth(installment: Installment, month: string) {
  if (installment.currentInstallment > installment.totalInstallments) return false
  if (!installment.firstInstallment) return true

  const [year, monthNumber] = month.split('-').map(Number)
  const first = new Date(`${installment.firstInstallment}T12:00:00`)
  if (Number.isNaN(first.getTime())) return true
  const dueMonth = new Date(first.getFullYear(), first.getMonth() + installment.currentInstallment - 1, 1, 12)
  const selectedMonth = new Date(year, monthNumber - 1, 1, 12)
  return dueMonth <= selectedMonth
}

function monthlyCommitments(
  month: string,
  transactions: Transaction[],
  fixedBills: FixedBill[],
  subscriptions: Subscription[],
  installments: Installment[],
) {
  const bills = fixedBills
    .filter((bill) => bill.active && !hasRecordedCharge(transactions, month, bill.title, bill.amount, bill.id))
    .reduce((total, bill) => total + bill.amount, 0)
  const subs = subscriptions
    .filter((subscription) => subscriptionChargesThisMonth(subscription, month) > 0)
    .filter((subscription) => !hasRecordedCharge(transactions, month, subscription.name, subscription.amount))
    .reduce((total, subscription) => total + subscription.amount * subscriptionChargesThisMonth(subscription, month), 0)
  const installmentsTotal = installments
    .filter((installment) => installmentIsDueThisMonth(installment, month))
    .filter((installment) => !hasRecordedCharge(transactions, month, installment.title, installment.installmentAmount))
    .reduce((total, installment) => total + installment.installmentAmount, 0)

  return bills + subs + installmentsTotal
}

// ─── Componentes de linha compartilhados ──────────────────────────────────────

function DeleteButton({ onClick, onEdit }: { onClick: () => void; onEdit?: () => void }) {
  return (
    <div className="flex shrink-0 items-center gap-0.5">
      {onEdit && (
        <button onClick={(event) => { event.stopPropagation(); onEdit() }}
          className="rounded-lg p-1.5 text-muted-foreground/60 hover:bg-primary/10 hover:text-primary transition-colors cursor-pointer"
          aria-label="Editar">
          <Pencil size={14} />
        </button>
      )}
      <button onClick={(event) => { event.stopPropagation(); onClick() }}
        className="rounded-lg p-1.5 text-muted-foreground/50 hover:bg-destructive/10 hover:text-destructive transition-colors cursor-pointer"
        aria-label="Excluir">
        <Trash2 size={14} />
      </button>
    </div>
  )
}

// ─── Página Principal ─────────────────────────────────────────────────────────

function accountRolesLabel(account: FinancialAccount) {
  return account.roles.length === 2
    ? 'recebe e paga'
    : account.roles[0] === 'receiving'
      ? 'recebimento'
      : 'pagamento'
}

function accountInitials(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean)
  return (words.length > 1 ? `${words[0][0]}${words[words.length - 1][0]}` : words[0]?.slice(0, 2) ?? '??').toUpperCase()
}

function LegacyAccountSwitcher({
  accounts,
  selectedAccountId,
  onSelect,
  onManage,
}: {
  accounts: FinancialAccount[]
  selectedAccountId: string
  onSelect: (id: string) => void
  onManage: () => void
}) {
  const selected = accounts.find((account) => account.id === selectedAccountId)

  return (
    <div className="mb-6 flex flex-col gap-3 rounded-2xl border border-border/60 bg-muted/20 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-center gap-3">
        <span className="size-2 shrink-0 rounded-full bg-primary" aria-hidden="true" />
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">Conta em foco</p>
          <select
            value={selectedAccountId}
            onChange={(event) => onSelect(event.target.value)}
            className="mt-0.5 max-w-full bg-transparent text-sm font-medium outline-none"
            aria-label="Selecionar conta em foco"
          >
            <option value="all">Todas as contas</option>
            {accounts.map((account) => (
              <option key={account.id} value={account.id}>
                {account.name} — {accountRolesLabel(account)}
              </option>
            ))}
          </select>
        </div>
        {selected && (
          <span className="hidden text-[11px] text-muted-foreground sm:inline">{accountRolesLabel(selected)}</span>
        )}
      </div>
      <button type="button" onClick={onManage} className="self-start text-xs font-medium text-primary hover:underline sm:self-auto">
        Gerenciar contas
      </button>
    </div>
  )
}

function AccountSwitcher({
  accounts,
  selectedAccountId,
  onSelect,
  onManage,
}: {
  accounts: FinancialAccount[]
  selectedAccountId: string
  onSelect: (id: string) => void
  onManage: () => void
}) {
  const isOverviewSelected = selectedAccountId === 'all'

  return (
    <section className="mb-5 border-b border-border/60 pb-4 sm:mb-6 sm:pb-5" aria-label="Conta em foco">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">Conta em foco</p>
          <p className="mt-1 text-xs text-muted-foreground">Escolha uma conta para filtrar o resumo e as movimentações.</p>
        </div>
        <button
          type="button"
          onClick={onManage}
          className="rounded-lg px-2 py-1.5 text-xs font-medium text-primary transition-colors hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          Gerenciar contas
        </button>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2 sm:mt-4 sm:grid-cols-2 lg:grid-cols-3" role="group" aria-label="Contas financeiras">
        <button
          type="button"
          aria-pressed={isOverviewSelected}
          onClick={() => onSelect('all')}
          className={cn(
            'group flex min-h-[68px] min-w-0 items-center gap-2 rounded-xl border px-2.5 py-2.5 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 sm:min-h-[74px] sm:gap-3 sm:px-3.5 sm:py-3',
            isOverviewSelected
              ? 'border-primary/60 bg-primary/[0.07] shadow-sm'
              : 'border-border/60 bg-background/40 hover:border-primary/30 hover:bg-muted/40',
          )}
        >
          <span className={cn(
            'flex size-10 shrink-0 items-center justify-center rounded-lg text-base font-semibold transition-colors',
            isOverviewSelected ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground group-hover:text-foreground',
          )}>
            <Wallet size={18} aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold">Visão geral</span>
            <span className="mt-0.5 block text-xs text-muted-foreground">Todas as contas</span>
          </span>
          {isOverviewSelected && <span className="text-[10px] font-semibold uppercase tracking-wide text-primary">Ativa</span>}
        </button>

        {accounts.map((account) => {
          const isSelected = account.id === selectedAccountId

          return (
            <button
              key={account.id}
              type="button"
              aria-pressed={isSelected}
              onClick={() => onSelect(account.id)}
              className={cn(
                'group flex min-h-[68px] min-w-0 items-center gap-2 rounded-xl border px-2.5 py-2.5 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 sm:min-h-[74px] sm:gap-3 sm:px-3.5 sm:py-3',
                isSelected
                  ? 'border-primary/60 bg-primary/[0.07] shadow-sm'
                  : 'border-border/60 bg-background/40 hover:border-primary/30 hover:bg-muted/40',
              )}
            >
              <span className={cn(
                'flex size-10 shrink-0 items-center justify-center rounded-lg text-[11px] font-bold tracking-wide transition-colors',
                isSelected ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground group-hover:text-foreground',
              )}>
                {accountInitials(account.name)}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">{account.name}</span>
                <span className="mt-0.5 block truncate text-xs text-muted-foreground">{accountRolesLabel(account)}</span>
              </span>
              {isSelected && <span className="text-[10px] font-semibold uppercase tracking-wide text-primary">Ativa</span>}
            </button>
          )
        })}
      </div>
    </section>
  )
}

export function FinancePage() {
  const accounts = useFinanceStore((s) => s.accounts)
  const transactions = useFinanceStore((s) => s.transactions)
  const fixedBills = useFinanceStore((s) => s.fixedBills)
  const subscriptions = useFinanceStore((s) => s.subscriptions)
  const cards = useFinanceStore((s) => s.cards)
  const installments = useFinanceStore((s) => s.installments)
  const goals = useFinanceStore((s) => s.goals)
  const savingsBoxes = useFinanceStore((s) => s.savingsBoxes)
  const deleteTransaction = useFinanceStore((s) => s.deleteTransaction)
  const deleteFixedBill = useFinanceStore((s) => s.deleteFixedBill)
  const deleteSubscription = useFinanceStore((s) => s.deleteSubscription)
  const toggleSubscription = useFinanceStore((s) => s.toggleSubscription)
  const deleteCard = useFinanceStore((s) => s.deleteCard)
  const advanceInstallment = useFinanceStore((s) => s.advanceInstallment)
  const rewindInstallment = useFinanceStore((s) => s.rewindInstallment)
  const deleteInstallment = useFinanceStore((s) => s.deleteInstallment)
  const deleteGoal = useFinanceStore((s) => s.deleteGoal)
  const deleteBox = useFinanceStore((s) => s.deleteBox)

  const [tab, setTab] = useState('resumo')
  const [addTxOpen, setAddTxOpen] = useState(false)
  const [addBillOpen, setAddBillOpen] = useState(false)
  const [addSubOpen, setAddSubOpen] = useState(false)
  const [addCardOpen, setAddCardOpen] = useState(false)
  const [addInstOpen, setAddInstOpen] = useState(false)
  const [editTransactionId, setEditTransactionId] = useState<string | undefined>()
  const [editBillId, setEditBillId] = useState<string | undefined>()
  const [editSubscriptionId, setEditSubscriptionId] = useState<string | undefined>()
  const [editCardId, setEditCardId] = useState<string | undefined>()
  const [editInstallmentId, setEditInstallmentId] = useState<string | undefined>()
  const [goalOpen, setGoalOpen] = useState(false)
  const [goalEditId, setGoalEditId] = useState<string | undefined>()
  const [boxOpen, setBoxOpen] = useState(false)
  const [boxEditId, setBoxEditId] = useState<string | undefined>()
  const [accountsOpen, setAccountsOpen] = useState(false)
  const [selectedAccountId, setSelectedAccountId] = useState('all')
  const [selectedCardId, setSelectedCardId] = useState('all')
  const [cardFilterOpen, setCardFilterOpen] = useState(false)

  useEffect(() => {
    if (accounts.length === 0) {
      setSelectedAccountId('all')
    } else if (selectedAccountId !== 'all' && !accounts.some((account) => account.id === selectedAccountId)) {
      setSelectedAccountId('all')
    }
  }, [accounts, selectedAccountId])

  const selectedAccount = accounts.find((account) => account.id === selectedAccountId)
  const visibleTransactions = selectedAccountId === 'all' || !selectedAccount
    ? transactions
    : transactions.filter((transaction) =>
        transaction.accountId === selectedAccountId ||
        (!transaction.accountId && transaction.account === selectedAccount.name),
      )
  // Registros que ainda não possuem vínculo com uma conta ficam apenas na visão geral.
  const isOverview = selectedAccountId === 'all' || !selectedAccount
  const visibleCards = isOverview
    ? cards
    : cards.filter((card) => normalizeTitle(card.bank ?? card.name) === normalizeTitle(selectedAccount.name))
  const visibleCardIds = new Set(visibleCards.map((card) => card.id))
  const visibleInstallments = isOverview
    ? installments
    : installments.filter((installment) => visibleCardIds.has(installment.cardId))
  const filteredCards = selectedCardId === 'all'
    ? visibleCards
    : visibleCards.filter((card) => card.id === selectedCardId)
  const filteredInstallments = selectedCardId === 'all'
    ? visibleInstallments
    : visibleInstallments.filter((installment) => installment.cardId === selectedCardId)
  useEffect(() => {
    if (selectedCardId !== 'all' && !visibleCards.some((card) => card.id === selectedCardId)) {
      setSelectedCardId('all')
    }
  }, [visibleCards, selectedCardId])

  if (accounts.length === 0) {
    return <FinanceAccountsSetup onComplete={(ids) => setSelectedAccountId(ids[0] ?? 'all')} />
  }
  const visibleBills = isOverview ? fixedBills : []
  const visibleSubscriptions = isOverview ? subscriptions : []
  const visibleGoals = isOverview ? goals : []
  const visibleSavingsBoxes = isOverview ? savingsBoxes : []

  // Derivados do Resumo
  const currMonth = currentMonthStr()
  const monthIncome = visibleTransactions
    .filter((t) => t.type === 'income' && t.date.startsWith(currMonth))
    .reduce((acc, t) => acc + t.amount, 0)
  const monthExpense = visibleTransactions
    .filter((t) => t.type === 'expense' && t.date.startsWith(currMonth))
    .reduce((acc, t) => acc + t.amount, 0) + (
      selectedAccountId === 'all'
        ? monthlyCommitments(currMonth, transactions, fixedBills, subscriptions, installments)
        : 0
    )
  const totalBoxes = visibleSavingsBoxes.reduce((acc, b) => acc + b.currentAmount, 0)
  const activeSubsTotal = visibleSubscriptions
    .filter((s) => s.active)
    .reduce((acc, s) => acc + (
      s.billingCycle === 'yearly'
        ? s.amount / 12
        : s.billingCycle === 'weekly'
          ? s.amount * 52 / 12
          : s.amount
    ), 0)

  const today = new Date().getDate()
  const pendingBills = visibleBills
    .filter((b) => b.active && b.dayOfMonth >= today)
    .sort((a, b) => a.dayOfMonth - b.dayOfMonth)
    .slice(0, 5)

  const sortedTx = [...visibleTransactions].sort((a, b) => b.date.localeCompare(a.date))

  const openNewGoal = () => { setGoalEditId(undefined); setGoalOpen(true) }
  const openEditGoal = (id: string) => { setGoalEditId(id); setGoalOpen(true) }
  const openNewBox = () => { setBoxEditId(undefined); setBoxOpen(true) }
  const openEditBox = (id: string) => { setBoxEditId(id); setBoxOpen(true) }

  return (
    <div className="mx-auto w-full max-w-[1200px] min-w-0 px-3 py-4 sm:p-6 lg:p-8">
      {/* Header */}
      <div className={cn('mb-5 flex flex-wrap items-center justify-between gap-3 sm:mb-8 sm:items-end sm:gap-4', enter)}>
        <div>
          <h1 className="flex items-center gap-2.5 text-2xl font-bold tracking-tight sm:gap-3 sm:text-3xl">
            <span className="flex size-9 items-center justify-center rounded-xl bg-primary/10 sm:size-11 sm:rounded-2xl">
              <Wallet size={19} className="text-primary sm:hidden" />
              <Wallet size={22} className="hidden text-primary sm:block" />
            </span>
            Finanças
          </h1>
          <p className="text-muted-foreground mt-2">
            {visibleTransactions.length} transações · {visibleCards.length} cartões · {visibleGoals.length} metas
          </p>
        </div>
        {tab !== 'resumo' && tab !== 'cartoes' && (
          <Button
            className="rounded-xl gap-1.5 shadow-md"
            onClick={() => {
              if (tab === 'transacoes') setAddTxOpen(true)
              else if (tab === 'contas') setAddBillOpen(true)
              else if (tab === 'assinaturas') setAddSubOpen(true)
              else if (tab === 'metas') openNewGoal()
              else if (tab === 'caixinhas') openNewBox()
            }}
          >
            <Plus size={15} />
            {tab === 'transacoes' && 'Nova transação'}
            {tab === 'contas' && 'Nova conta fixa'}
            {tab === 'assinaturas' && 'Nova assinatura'}
            {tab === 'metas' && 'Nova meta'}
            {tab === 'caixinhas' && 'Nova caixinha'}
          </Button>
        )}
      </div>

      <AccountSwitcher
        accounts={accounts}
        selectedAccountId={selectedAccountId}
        onSelect={setSelectedAccountId}
        onManage={() => setAccountsOpen(true)}
      />

      <Tabs value={tab} onValueChange={setTab} className={enter}>
        <TabList className="mb-4 flex w-full flex-wrap items-center justify-start gap-1 overflow-visible">
            <Tab value="resumo" className="shrink-0">Resumo</Tab>
            <Tab value="transacoes" className="shrink-0">Transações</Tab>
            <Tab value="contas" className="shrink-0">Contas Fixas</Tab>
            <Tab value="assinaturas" className="shrink-0">Assinaturas</Tab>
            <Tab value="cartoes" className="shrink-0">Cartões</Tab>
            <Tab value="metas" className="shrink-0">Metas</Tab>
            <Tab value="caixinhas" className="shrink-0">Caixinhas</Tab>
        </TabList>

        {/* ── Resumo ───────────────────────────────────────────── */}
        <TabPanel value="resumo">
          <div className="mb-5 grid grid-cols-2 gap-2.5 sm:mb-6 sm:gap-3 md:grid-cols-4 md:gap-4">
            {[
              { label: 'Receitas do mês', value: monthIncome, icon: TrendingUp, color: '#6a634d' },
              { label: 'Despesas do mês', value: monthExpense, icon: TrendingDown, color: '#d1bdb8' },
              { label: 'Saldo do mês', value: monthIncome - monthExpense, icon: Banknote, color: monthIncome - monthExpense >= 0 ? '#6a634d' : '#d1bdb8' },
              { label: 'Em caixinhas', value: totalBoxes, icon: PiggyBank, color: '#b76f06' },
            ].map((s) => (
              <Card key={s.label} glass hover className="relative overflow-hidden">
                <div className="flex items-start justify-between">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-muted-foreground">{s.label}</p>
                    <p className="mt-0.5 break-words text-xl font-bold tabular-nums sm:text-2xl [overflow-wrap:anywhere]">{formatBRL(s.value)}</p>
                  </div>
                  <div className="flex size-10 items-center justify-center rounded-xl"
                    style={{ backgroundColor: s.color + '18' }}>
                    <s.icon size={18} style={{ color: s.color }} />
                  </div>
                </div>
              </Card>
            ))}
          </div>

          <p className="-mt-3 mb-6 text-xs text-muted-foreground">
            {selectedAccountId === 'all'
              ? 'As despesas incluem transações do mês, contas fixas, assinaturas e parcelas ativas.'
              : 'Este resumo considera os lançamentos da conta selecionada; compromissos sem conta vinculada aparecem na visão geral.'}
          </p>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Próximas contas */}
            <Card glass>
              <CardHeader className="flex-col items-start gap-2 pb-0 sm:flex-row sm:items-center sm:justify-between">
                <CardTitle className="text-base flex items-center gap-2">
                  <Repeat size={16} className="text-primary" />
                  Próximas contas fixas
                </CardTitle>
              </CardHeader>
              <div className="px-3 py-3 space-y-0.5">
                {pendingBills.length > 0 ? pendingBills.map((b) => (
                  <div key={b.id} className="flex items-center gap-3 rounded-xl px-3 py-2.5 hover:bg-muted/40 transition-colors">
                    <div className="flex size-9 shrink-0 items-center justify-center rounded-xl text-xs font-bold tabular-nums"
                      style={{ backgroundColor: '#d1bdb818', color: '#d1bdb8' }}>
                      {b.dayOfMonth}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium truncate">{b.title}</p>
                      <p className="text-[11px] text-muted-foreground">dia {b.dayOfMonth}</p>
                    </div>
                    <span className="text-sm font-semibold tabular-nums">{formatBRL(b.amount)}</span>
                  </div>
                )) : (
                  <p className="text-sm text-muted-foreground text-center py-4">Nenhuma conta a vencer.</p>
                )}
              </div>
            </Card>

            {/* Metas em andamento */}
            <Card glass>
              <CardHeader className="flex-col items-start gap-2 pb-0 sm:flex-row sm:items-center sm:justify-between">
                <CardTitle className="text-base flex items-center gap-2">
                  <Target size={16} className="text-success" />
                  Metas em andamento
                </CardTitle>
              </CardHeader>
              <div className="px-5 py-3 space-y-3.5">
                {visibleGoals.slice(0, 3).map((g) => {
                  const pct = Math.round((g.currentAmount / g.targetAmount) * 100)
                  return (
                    <div key={g.id}>
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="text-xs font-medium">{g.title}</span>
                        <span className="text-[11px] text-muted-foreground tabular-nums">
                          <span className="font-semibold text-foreground">{formatBRL(g.currentAmount)}</span>
                          /{formatBRL(g.targetAmount)}
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-muted/80 overflow-hidden">
                        <div className="h-full rounded-full transition-all duration-700" style={{ width: `${Math.min(pct, 100)}%`, background: g.color, boxShadow: `0 1px 6px -1px ${g.color}80` }} />
                      </div>
                    </div>
                  )
                })}
                {visibleGoals.length === 0 && <p className="text-sm text-muted-foreground text-center py-2">Nenhuma meta ainda.</p>}
              </div>
            </Card>
          </div>
        </TabPanel>

        {/* ── Transações ─────────────────────────────────────── */}
        <TabPanel value="transacoes">
          <Card glass>
            <CardHeader className="flex-col items-start gap-2 pb-0 sm:flex-row sm:items-center sm:justify-between">
              <CardTitle className="text-base">Todas as transações</CardTitle>
              <span className="text-[11px] text-muted-foreground tabular-nums">{visibleTransactions.length} registros</span>
            </CardHeader>
            <div className="px-3 py-3 space-y-0.5">
              {sortedTx.length > 0 ? sortedTx.map((t) => (
                <div key={t.id} className="group flex flex-wrap items-center gap-2.5 rounded-xl px-2 py-2.5 hover:bg-muted/40 transition-colors sm:flex-nowrap sm:gap-3 sm:px-3">
                  <div className="flex size-9 shrink-0 items-center justify-center rounded-xl"
                    style={{ backgroundColor: (t.type === 'income' ? '#6a634d' : '#d1bdb8') + '18' }}>
                    {t.type === 'income' ? <ArrowUpRight size={15} style={{ color: '#6a634d' }} /> : <ArrowDownRight size={15} style={{ color: '#d1bdb8' }} />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium truncate">{t.title}</p>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <p className="text-[11px] text-muted-foreground">
                        {t.category}
                        {t.paymentMethod ? ` · ${t.paymentMethod}` : ''}
                        {t.account ? ` · ${t.type === 'income' ? 'recebimento' : 'pagamento'}: ${t.account}` : ''}
                        {' · '}{new Date(t.date + 'T12:00:00').toLocaleDateString('pt-BR')}
                      </p>
                      {t.status === 'pending' && (
                        <span className="text-[10px] font-semibold text-warning dark:text-warning uppercase tracking-wide">Pendente</span>
                      )}
                    </div>
                  </div>
                  <span className={cn('text-sm font-semibold tabular-nums', t.type === 'income' ? 'text-success dark:text-success' : '')}>
                    {t.type === 'income' ? '+' : '-'}{formatBRL(t.amount)}
                  </span>
                  <DeleteButton onEdit={() => { setEditTransactionId(t.id); setAddTxOpen(true) }} onClick={() => deleteTransaction(t.id)} />
                </div>
              )) : (
                <p className="text-sm text-muted-foreground text-center py-6">Nenhuma transação ainda.</p>
              )}
            </div>
          </Card>
        </TabPanel>

        {/* ── Contas Fixas ───────────────────────────────────── */}
        <TabPanel value="contas">
          <Card glass>
            <CardHeader className="flex-col items-start gap-2 pb-0 sm:flex-row sm:items-center sm:justify-between">
              <CardTitle className="text-base">Contas fixas</CardTitle>
              <span className="text-[11px] text-muted-foreground tabular-nums">{visibleBills.filter((b) => b.active).length} ativas</span>
            </CardHeader>
            <div className="px-3 py-3 space-y-0.5">
              {visibleBills.length > 0 ? visibleBills.map((b) => (
                <div key={b.id} className="group flex flex-wrap items-center gap-2.5 rounded-xl px-2 py-2.5 hover:bg-muted/40 transition-colors sm:flex-nowrap sm:gap-3 sm:px-3">
                  <div className="flex size-9 shrink-0 items-center justify-center rounded-xl text-xs font-bold tabular-nums"
                    style={{ backgroundColor: '#d1bdb818', color: '#d1bdb8' }}>
                    {b.dayOfMonth}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className={cn('text-sm font-medium truncate', !b.active && 'line-through text-muted-foreground')}>{b.title}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {b.category} · dia {b.dayOfMonth}{b.paymentMethod ? ` · ${b.paymentMethod}` : ''}
                    </p>
                  </div>
                  <span className="text-sm font-semibold tabular-nums">{formatBRL(b.amount)}</span>
                  <Switch checked={b.active} onCheckedChange={() => useFinanceStore.getState().updateFixedBill(b.id, { active: !b.active })} />
                  <DeleteButton onEdit={() => { setEditBillId(b.id); setAddBillOpen(true) }} onClick={() => deleteFixedBill(b.id)} />
                </div>
              )) : (
                <p className="text-sm text-muted-foreground text-center py-6">Nenhuma conta fixa cadastrada.</p>
              )}
            </div>
          </Card>
        </TabPanel>

        {/* ── Assinaturas ────────────────────────────────────── */}
        <TabPanel value="assinaturas">
          <Card glass>
            <CardHeader className="flex-col items-start gap-2 pb-0 sm:flex-row sm:items-center sm:justify-between">
              <CardTitle className="text-base flex items-center gap-2">
                <Repeat size={16} className="text-primary" />
                Assinaturas
              </CardTitle>
              <span className="text-[11px] text-muted-foreground tabular-nums">
                {formatBRL(activeSubsTotal)}/mês
              </span>
            </CardHeader>
            <div className="px-3 py-3 space-y-0.5">
              {visibleSubscriptions.length > 0 ? visibleSubscriptions.map((s) => (
                <div key={s.id} className="group flex flex-wrap items-center gap-2.5 rounded-xl px-2 py-2.5 hover:bg-muted/40 transition-colors sm:flex-nowrap sm:gap-3 sm:px-3">
                  <div className="flex size-9 shrink-0 items-center justify-center rounded-xl"
                    style={{ backgroundColor: '#ddd6c618' }}>
                    <CreditCard size={15} style={{ color: '#ddd6c6' }} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className={cn('text-sm font-medium truncate', !s.active && 'line-through text-muted-foreground')}>{s.name}</p>
                    <p className="text-[11px] text-muted-foreground">{s.category} · {s.billingCycle === 'monthly' ? 'Mensal' : s.billingCycle === 'yearly' ? 'Anual' : 'Semanal'}</p>
                  </div>
                  <span className="text-sm font-semibold tabular-nums">{formatBRL(s.amount)}</span>
                  <Switch checked={s.active} onCheckedChange={() => toggleSubscription(s.id)} />
                  <DeleteButton onEdit={() => { setEditSubscriptionId(s.id); setAddSubOpen(true) }} onClick={() => deleteSubscription(s.id)} />
                </div>
              )) : (
                <p className="text-sm text-muted-foreground text-center py-6">Nenhuma assinatura.</p>
              )}
            </div>
          </Card>
        </TabPanel>

        {/* ── Cartões ────────────────────────────────────────── */}
        <TabPanel value="cartoes">
          <Card glass>
            <CardHeader className="flex-col items-start gap-2 pb-0 sm:flex-row sm:items-center sm:justify-between">
              <CardTitle className="text-base flex items-center gap-2">
                <CreditCard size={16} className="text-primary" />
                Cartões de crédito
              </CardTitle>
              <div className="flex w-full flex-wrap items-center justify-between gap-2 sm:w-auto sm:justify-end sm:gap-3">
                <Button variant="outline" size="sm" className="max-w-[45vw] truncate rounded-xl text-xs sm:max-w-none" onClick={() => setCardFilterOpen(true)}>
                  {selectedCardId === 'all' ? 'Todos os cartões' : visibleCards.find((card) => card.id === selectedCardId)?.name ?? 'Filtrar cartões'}
                </Button>
                <span className="text-[11px] text-muted-foreground tabular-nums">{filteredCards.length}</span>
                <Button variant="outline" size="sm" className="rounded-xl gap-1 text-xs" onClick={() => setAddCardOpen(true)}>
                  <Plus size={13} />
                  <span className="sm:hidden">Novo cartão</span>
                  <span className="hidden sm:inline">Novo cartão de crédito</span>
                </Button>
              </div>
            </CardHeader>
            <div className="px-3 py-3 space-y-0.5">
              {filteredCards.length > 0 ? filteredCards.map((c) => {
                const used = visibleInstallments.filter((i) => i.cardId === c.id).reduce((acc, i) => acc + i.installmentAmount, 0)
                const pct = c.limit > 0 ? Math.round((used / c.limit) * 100) : 0
                return (
                  <div key={c.id} className="group flex flex-wrap items-center gap-2.5 rounded-xl px-2 py-2.5 hover:bg-muted/40 transition-colors sm:flex-nowrap sm:gap-3 sm:px-3">
                    <div className="flex size-9 shrink-0 items-center justify-center rounded-xl" style={{ backgroundColor: c.color + '18' }}>
                      <CreditCard size={15} style={{ color: c.color }} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium">{c.name}</p>
                      <p className="text-[11px] text-muted-foreground">
                        {c.brand}{c.brand ? ' · ' : ''}{c.lastDigits ? `•••• ${c.lastDigits} · ` : ''}fecha dia {c.closingDay} · vence dia {c.dueDay}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-xs tabular-nums">
                        <span className="font-semibold">{formatBRL(used)}</span>
                        {c.limit > 0 && <span className="text-muted-foreground"> / {formatBRL(c.limit)}</span>}
                      </p>
                      {c.limit > 0 && (
                        <div className="h-1.5 w-20 rounded-full bg-muted/80 mt-1 ml-auto overflow-hidden">
                          <div className="h-full rounded-full" style={{ width: `${Math.min(pct, 100)}%`, backgroundColor: pct > 80 ? '#d1bdb8' : c.color }} />
                        </div>
                      )}
                    </div>
                    <DeleteButton onEdit={() => { setEditCardId(c.id); setAddCardOpen(true) }} onClick={() => deleteCard(c.id)} />
                  </div>
                )
              }) : (
                <p className="text-sm text-muted-foreground text-center py-6">Nenhum cartão cadastrado.</p>
              )}
            </div>
          </Card>

          {/* Parcelamentos por cartão */}
          <Card glass className="mt-4">
            <CardHeader className="flex-col items-start gap-2 pb-0 sm:flex-row sm:items-center sm:justify-between">
              <CardTitle className="text-base flex items-center gap-2">
                <Repeat size={16} className="text-primary" />
                Parcelamentos
              </CardTitle>
              <Button variant="outline" size="sm" className="rounded-xl gap-1 text-xs" onClick={() => setAddInstOpen(true)}>
                <Plus size={13} />
                Novo parcelamento
              </Button>
            </CardHeader>
            <div className="px-3 py-3 space-y-0.5">
              {filteredInstallments.length > 0 ? filteredInstallments.map((inst) => {
                const card = cards.find((c) => c.id === inst.cardId)
                return (
                  <div key={inst.id} className="group flex flex-col items-stretch gap-2.5 rounded-xl border-b border-border/40 px-2 py-3 last:border-b-0 hover:bg-muted/40 transition-colors sm:flex-row sm:items-center sm:gap-3 sm:px-3 sm:py-2.5">
                    <div className="flex size-9 shrink-0 items-center justify-center rounded-xl text-[10px] font-bold tabular-nums" style={{ backgroundColor: (card?.color ?? '#6a634d') + '18', color: card?.color }}>
                      {inst.currentInstallment}/{inst.totalInstallments}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium truncate">{inst.title}</p>
                      <p className="text-[11px] text-muted-foreground">
                        {card?.name ?? 'Sem cartão'} · {inst.category} · {formatBRL(inst.installmentAmount)}/mês
                        {inst.firstInstallment ? ` · desde ${new Date(inst.firstInstallment + 'T12:00:00').toLocaleDateString('pt-BR')}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-muted-foreground tabular-nums">{formatBRL(inst.totalAmount)}</span>
                      {inst.currentInstallment > 1 && (
                        <button onClick={() => rewindInstallment(inst.id)}
                          className="rounded-lg border border-border/60 px-2 py-1 text-[10px] font-medium hover:bg-muted transition-colors cursor-pointer"
                          aria-label="Recuar parcela">
                          −1
                        </button>
                      )}
                      {inst.currentInstallment < inst.totalInstallments && (
                        <button onClick={() => advanceInstallment(inst.id)}
                          className="rounded-lg border border-border/60 px-2 py-1 text-[10px] font-medium hover:bg-muted transition-colors cursor-pointer"
                          aria-label="Avançar parcela">
                          +1
                        </button>
                      )}
                      <DeleteButton onEdit={() => { setEditInstallmentId(inst.id); setAddInstOpen(true) }} onClick={() => deleteInstallment(inst.id)} />
                    </div>
                  </div>
                )
              }) : (
                <p className="text-sm text-muted-foreground text-center py-6">Nenhum parcelamento.</p>
              )}
            </div>
          </Card>
        </TabPanel>

        {/* ── Metas ──────────────────────────────────────────── */}
        <TabPanel value="metas">
          <Card glass>
            <CardHeader className="flex-col items-start gap-2 pb-0 sm:flex-row sm:items-center sm:justify-between">
              <CardTitle className="text-base flex items-center gap-2">
                <Target size={16} className="text-success" />
                Metas financeiras
              </CardTitle>
              <span className="text-[11px] text-muted-foreground tabular-nums">{visibleGoals.length}</span>
            </CardHeader>
            <div className="px-5 py-3 space-y-4">
              {visibleGoals.length > 0 ? visibleGoals.map((g) => {
                const pct = Math.round((g.currentAmount / g.targetAmount) * 100)
                return (
                  <div key={g.id} className="group flex items-center gap-4 rounded-xl px-3 py-2.5 hover:bg-muted/40 transition-colors cursor-pointer" onClick={() => openEditGoal(g.id)}>
                    <div className="flex size-10 shrink-0 items-center justify-center rounded-xl" style={{ backgroundColor: g.color + '18' }}>
                      <Target size={16} style={{ color: g.color }} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between mb-1">
                        <p className="text-sm font-medium truncate">{g.title}</p>
                        <p className="text-[11px] text-muted-foreground tabular-nums">
                          <span className="font-semibold text-foreground">{formatBRL(g.currentAmount)}</span> / {formatBRL(g.targetAmount)}
                        </p>
                      </div>
                      <div className="h-2 rounded-full bg-muted/80 overflow-hidden">
                        <div className="h-full rounded-full transition-all duration-700" style={{ width: `${Math.min(pct, 100)}%`, background: g.color, boxShadow: `0 1px 6px -1px ${g.color}80` }} />
                      </div>
                      <div className="flex items-center gap-3 mt-1">
                        <span className="text-[10px] font-semibold text-muted-foreground">{pct}% concluído</span>
                        {g.deadline && <span className="text-[10px] text-muted-foreground">prazo: {new Date(g.deadline + 'T12:00:00').toLocaleDateString('pt-BR')}</span>}
                      </div>
                    </div>
                    <DeleteButton onEdit={() => openEditGoal(g.id)} onClick={() => deleteGoal(g.id)} />
                  </div>
                )
              }) : (
                <p className="text-sm text-muted-foreground text-center py-6">Nenhuma meta criada.</p>
              )}
            </div>
          </Card>
        </TabPanel>

        {/* ── Caixinhas ──────────────────────────────────────── */}
        <TabPanel value="caixinhas">
          <Card glass>
            <CardHeader className="flex-col items-start gap-2 pb-0 sm:flex-row sm:items-center sm:justify-between">
              <CardTitle className="text-base flex items-center gap-2">
                <PiggyBank size={16} className="text-success" />
                Caixinhas financeiras
              </CardTitle>
              <span className="text-[11px] text-muted-foreground tabular-nums">{visibleSavingsBoxes.length}</span>
            </CardHeader>
            <div className="px-5 py-3 space-y-4">
              {visibleSavingsBoxes.length > 0 ? visibleSavingsBoxes.map((b) => {
                const pct = b.targetAmount > 0
                  ? Math.round((b.currentAmount / b.targetAmount) * 100)
                  : 0
                return (
                  <div key={b.id} className="group flex items-center gap-4 rounded-xl px-3 py-2.5 hover:bg-muted/40 transition-colors cursor-pointer" onClick={() => openEditBox(b.id)}>
                    <div className="flex size-10 shrink-0 items-center justify-center rounded-xl" style={{ backgroundColor: b.color + '18' }}>
                      <PiggyBank size={16} style={{ color: b.color }} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between mb-1">
                        <p className="text-sm font-medium truncate">{b.name}</p>
                        <p className="text-[11px] text-muted-foreground tabular-nums">
                          <span className="font-semibold text-foreground">{formatBRL(b.currentAmount)}</span> / {formatBRL(b.targetAmount)}
                        </p>
                      </div>
                      <div className="h-2 rounded-full bg-muted/80 overflow-hidden">
                        <div className="h-full rounded-full transition-all duration-700" style={{ width: `${Math.min(pct, 100)}%`, background: b.color, boxShadow: `0 1px 6px -1px ${b.color}80` }} />
                      </div>
                      <div className="flex items-center gap-3 mt-1">
                        <span className="text-[10px] font-semibold text-muted-foreground">{pct}% concluído</span>
                        {b.deadline && <span className="text-[10px] text-muted-foreground">prazo: {new Date(b.deadline + 'T12:00:00').toLocaleDateString('pt-BR')}</span>}
                      </div>
                    </div>
                    <DeleteButton onEdit={() => openEditBox(b.id)} onClick={() => deleteBox(b.id)} />
                  </div>
                )
              }) : (
                <p className="text-sm text-muted-foreground text-center py-6">Nenhuma caixinha criada.</p>
              )}
            </div>
          </Card>
        </TabPanel>
      </Tabs>

      {/* Dialogs */}
      <AddTransactionDialog
        open={addTxOpen}
        editId={editTransactionId}
        onClose={() => { setAddTxOpen(false); setEditTransactionId(undefined) }}
        defaultAccountId={selectedAccountId === 'all' ? undefined : selectedAccountId}
      />
      <AccountsManagerDialog open={accountsOpen} onClose={() => setAccountsOpen(false)} />
      <AddFixedBillDialog open={addBillOpen} editId={editBillId} onClose={() => { setAddBillOpen(false); setEditBillId(undefined) }} />
      <AddSubscriptionDialog open={addSubOpen} editId={editSubscriptionId} onClose={() => { setAddSubOpen(false); setEditSubscriptionId(undefined) }} />
      <AddCardDialog open={addCardOpen} editId={editCardId} onClose={() => { setAddCardOpen(false); setEditCardId(undefined) }} />
      <AddInstallmentDialog open={addInstOpen} editId={editInstallmentId} onClose={() => { setAddInstOpen(false); setEditInstallmentId(undefined) }} />
      <GoalDialog open={goalOpen} onClose={() => { setGoalOpen(false); setGoalEditId(undefined) }} editId={goalEditId} />
      <SavingsBoxDialog open={boxOpen} onClose={() => { setBoxOpen(false); setBoxEditId(undefined) }} editId={boxEditId} />
      <Dialog open={cardFilterOpen} onOpenChange={setCardFilterOpen}>
        <DialogContent title="Filtrar cartões" description="Escolha quais cartões e parcelamentos deseja visualizar.">
          <div className="space-y-2">
            {[{ id: 'all', name: 'Todos os cartões' }, ...visibleCards.map((card) => ({ id: card.id, name: card.name }))].map((option) => (
              <button
                key={option.id}
                type="button"
                aria-pressed={selectedCardId === option.id}
                onClick={() => { setSelectedCardId(option.id); setCardFilterOpen(false) }}
                className={cn(
                  'flex w-full items-center justify-between rounded-xl border px-4 py-3 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
                  selectedCardId === option.id ? 'border-primary/60 bg-primary/[0.07] font-semibold' : 'border-border/60 hover:bg-muted/50',
                )}
              >
                {option.name}
                {selectedCardId === option.id && <span className="text-xs text-primary">Selecionado</span>}
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
