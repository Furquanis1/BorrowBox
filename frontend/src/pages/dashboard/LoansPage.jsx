import React, { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAsync } from '../../hooks/useAsync'
import { useWorkspaceDrawer } from '../../hooks/useWorkspaceDrawer'
import { useApp } from '../../contexts/AppContext'
import { useAuth } from '../../contexts/AuthContext'
import { requestService } from '../../services'
import EmptyState from '../../components/ui/EmptyState'
import Spinner from '../../components/ui/Spinner'
import Button from '../../components/ui/Button'
import ConversationDrawer from '../../components/dashboard/ConversationDrawer'
import Pagination from '../../components/Pagination'

const PAGE_SIZE = 8

const LOAN_STATES = new Set(['ACTIVE', 'RETURN_INITIATED', 'RETURN_REPORTED', 'COMPLETED', 'HANDOVER_DISPUTED', 'RETURN_DISPUTED'])

const STATE_BADGE = {
  ACTIVE: 'badge-teal',
  RETURN_INITIATED: 'badge-warning',
  RETURN_REPORTED: 'badge-info',
  COMPLETED: 'badge-neutral',
  HANDOVER_DISPUTED: 'badge-danger',
  RETURN_DISPUTED: 'badge-danger',
}

const STATE_LABEL = {
  ACTIVE: 'On loan',
  RETURN_INITIATED: 'Return in progress',
  RETURN_REPORTED: 'Return reported',
  COMPLETED: 'Completed',
  HANDOVER_DISPUTED: 'Handover disputed',
  RETURN_DISPUTED: 'Return disputed',
}

const CONVERSATION_LABEL = {
  ACTIVE: 'Conversation',
  RETURN_INITIATED: 'Conversation',
  RETURN_REPORTED: 'Conversation',
  COMPLETED: 'View conversation',
  HANDOVER_DISPUTED: 'View conversation',
  RETURN_DISPUTED: 'View conversation',
}

function formatCardDate(iso) {
  if (!iso) return ''
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

function LoanCard({
  loan,
  currentUserId,
  busy,
  onConversation,
  onOpenWorkspace,
  onConfirmReceipt,
  onStartReturn,
  onCompleteReturn,
  onConfirmReceived,
}) {
  const state = loan.state
  const isBorrower = currentUserId && loan.borrowerId === currentUserId
  const isLender = currentUserId && loan.lenderId === currentUserId
  // V2.2.4: due date and derived conditions come from the backend; no client-side
  // calculation is ever performed for dueSoon or overdue.
  const dueDate = loan.dueAt ? new Date(loan.dueAt) : null

  const canConfirmReceipt =
    isBorrower && state === 'ACTIVE' && loan.handoverWindowOpen && !loan.borrowerConfirmedAt
  const canStartReturn =
    isBorrower &&
    state === 'ACTIVE' &&
    loan.borrowerConfirmedAt &&
    !loan.extensionRequestPending &&
    !loan.extensionCounterPending
  const canCompleteReturn = isBorrower && state === 'RETURN_INITIATED'
  const canConfirmReceived = isLender && state === 'RETURN_REPORTED'

  const badgeClass =
    loan.overdue ? 'badge-danger' : loan.dueSoon ? 'badge-warning' : STATE_BADGE[state] || 'badge-neutral'
  const badgeLabel = loan.overdue ? 'Overdue' : loan.dueSoon ? 'Due soon' : STATE_LABEL[state] || state

  return (
    <li className="transaction-card">
      <div className="transaction-card-head">
        <div className="workspace-card-identity">
          <div className="transaction-card-main">
            <h3>{loan.title}</h3>
            <p className="transaction-card-subline">
              {isBorrower
                ? `${loan.lenderName} · ${loan.communityName}`
                : `${loan.borrowerName} · ${loan.communityName}`}
            </p>
            <p className="transaction-card-terms">
              &ldquo;{loan.agreedPurpose || loan.purpose}&rdquo; · {loan.agreedDurationDays || loan.requestedDurationDays}{' '}
              days
            </p>
          </div>
          <div className="workspace-card-meta">
            <span className="workspace-role-chip">{isBorrower ? 'Borrower' : 'Lender'}</span>
            {dueDate ? (
              <span className="workspace-date-chip">Due {formatCardDate(loan.dueAt)}</span>
            ) : loan.startedAt ? (
              <span className="workspace-date-chip">Started {formatCardDate(loan.startedAt)}</span>
            ) : formatCardDate(loan.createdAt) ? (
              <span className="workspace-date-chip">{formatCardDate(loan.createdAt)}</span>
            ) : null}
          </div>
        </div>
        <span className={`badge ${badgeClass}`}>
          {badgeLabel}
          <i className="bi bi-circle-fill transaction-reservation-dot" aria-hidden="true" />
        </span>
      </div>

      {state === 'COMPLETED' ? (
        <p className="transaction-card-note">
          Returned {loan.completedAt ? new Date(loan.completedAt).toLocaleDateString() : ''}.
        </p>
      ) : state === 'RETURN_REPORTED' ? (
        <p className="transaction-card-note">
          Handback reported. Awaiting the owner&apos;s receipt confirmation.
        </p>
      ) : state === 'RETURN_INITIATED' ? (
        <p className="transaction-card-note">
          Return in progress. Awaiting the handback report.
        </p>
      ) : state === 'HANDOVER_DISPUTED' ? (
        <p className="transaction-card-note">
          Handover disputed. The item was returned to available inventory.
        </p>
      ) : state === 'RETURN_DISPUTED' ? (
        <p className="transaction-card-note">
          Return disputed. The loan has been frozen for review.
        </p>
      ) : (
        <p className="transaction-card-note">
          {dueDate
            ? loan.startedAt
              ? `Started ${new Date(loan.startedAt).toLocaleDateString()} · due ${dueDate.toLocaleDateString()}.`
              : ''
            : loan.startedAt
            ? `Started ${new Date(loan.startedAt).toLocaleDateString()}.`
            : ''}
        </p>
      )}

      <div className="transaction-card-actions">
        <Button variant="outline" size="sm" onClick={() => onConversation()}>
          <i className="bi bi-chat-dots" aria-hidden="true" />
          {CONVERSATION_LABEL[state] || 'Conversation'}
        </Button>

        <Button variant="ghost" size="sm" onClick={() => onOpenWorkspace?.()}>
          <i className="bi bi-diagram-3" aria-hidden="true" />
          Open workspace
        </Button>

        {canConfirmReceipt && (
          <Button
            variant="primary"
            size="sm"
            loading={busy === `receipt:${loan.id}`}
            onClick={() => onConfirmReceipt()}
          >
            <i className="bi bi-check-circle" aria-hidden="true" />
            Confirm receipt
          </Button>
        )}

        {canStartReturn && (
          <Button
            variant="primary"
            size="sm"
            loading={busy === `return:${loan.id}`}
            onClick={() => onStartReturn()}
          >
            <i className="bi bi-arrow-90deg-left" aria-hidden="true" />
            Start return
          </Button>
        )}

        {canCompleteReturn && (
          <Button variant="primary" size="sm" onClick={() => onCompleteReturn()}>
            <i className="bi bi-camera" aria-hidden="true" />
            Complete return
          </Button>
        )}

        {canConfirmReceived && (
          <Button
            variant="primary"
            size="sm"
            loading={busy === `received:${loan.id}`}
            onClick={() => onConfirmReceived()}
          >
            <i className="bi bi-check-lg" aria-hidden="true" />
            Confirm received
          </Button>
        )}
      </div>
    </li>
  )
}

export default function LoansPage() {
  const { triggerRefresh, showToast } = useApp()
  const { user } = useAuth()
  const { openTx } = useWorkspaceDrawer()
  const [conversationTarget, setConversationTarget] = useState(null)
  const [busy, setBusy] = useState(null)
  const [page, setPage] = useState(0)
  const [searchParams, setSearchParams] = useSearchParams()
  const txParam = searchParams.get('tx')
  const drawerSurface = searchParams.get('surface')
  const fetchMine = useCallback(() => requestService.getMine(), [])
  const fetchLended = useCallback(() => requestService.getLendRequests(), [])
  const mineState = useAsync(fetchMine, [])
  const lendedState = useAsync(fetchLended, [])

  const loans = [...(mineState.data || []), ...(lendedState.data || [])].filter((t) =>
    LOAN_STATES.has(t.state)
  )

  const totalPages = Math.max(1, Math.ceil(loans.length / PAGE_SIZE))
  const safePage = Math.min(page, totalPages - 1)
  const pagedLoans = loans.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE)

  const clearTxParam = useCallback(() => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        next.delete('tx')
        return next
      },
      { replace: true }
    )
  }, [setSearchParams])

  useEffect(() => {
    // The unified workspace overlay owns `surface=overlay` deep links. Bare
    // `?tx=` keeps the legacy ConversationDrawer path for direct links/E2E.
    if (!txParam || drawerSurface === 'overlay') return

    const allLoans = [...(mineState.data || []), ...(lendedState.data || [])]
    const match = allLoans.find((transaction) => String(transaction.id) === String(txParam))
    if (match) {
      setConversationTarget(match)
      clearTxParam()
      return
    }

    if (!mineState.loading && !lendedState.loading) clearTxParam()
  }, [
    txParam,
    drawerSurface,
    mineState.data,
    mineState.loading,
    lendedState.data,
    lendedState.loading,
    clearTxParam,
  ])

  const handleDataChanged = async () => {
    triggerRefresh()
    await Promise.allSettled([mineState.reload(), lendedState.reload()])
  }

  const runAction = async (key, action, successMessage) => {
    setBusy(key)
    try {
      await action()
      showToast(successMessage)
      await handleDataChanged()
    } catch (err) {
      showToast(err?.message || 'Action failed', 'error')
    } finally {
      setBusy(null)
    }
  }

  const loading = mineState.loading || lendedState.loading
  const loadError = mineState.error || lendedState.error

  if (loading && loans.length === 0) {
    return (
      <div className="active-loans">
        <Spinner />
      </div>
    )
  }

  if (loadError && loans.length === 0) {
    return (
      <div className="active-loans">
        <EmptyState
          className="ledger-empty-state"
          stamp="Ledger unavailable"
          icon="bi-exclamation-triangle"
          title="Could not load loans"
          description={loadError.message}
        />
      </div>
    )
  }

  return (
    <div className="active-loans">
      <header className="requests-header">
        <h2>My loans</h2>
        <p>Items you are borrowing, returning, or have returned.</p>
      </header>

      {loans.length === 0 ? (
        <EmptyState
          className="ledger-empty-state"
          stamp="Loan ledger"
          icon="bi-clipboard-check"
          title="No loans yet"
          description="Once an approved request moves through handover, your active loans will show up here."
        />
      ) : (
        <ul className="transaction-list">
          {pagedLoans.map((loan) => (
            <LoanCard
              key={loan.id}
              loan={loan}
              currentUserId={user?.id}
              busy={busy}
              onConversation={() => setConversationTarget(loan)}
              onOpenWorkspace={() => openTx(loan.id)}
              onConfirmReceipt={() =>
                runAction(
                  `receipt:${loan.id}`,
                  () => requestService.confirmReceipt(loan.id),
                  'Receipt confirmed.'
                )
              }
              onStartReturn={() =>
                runAction(
                  `return:${loan.id}`,
                  () => requestService.initiateReturn(loan.id),
                  'Return started.'
                )
              }
              onCompleteReturn={() => setConversationTarget(loan)}
              onConfirmReceived={() =>
                runAction(
                  `received:${loan.id}`,
                  () => requestService.confirmReturn(loan.id),
                  'Return confirmed.'
                )
              }
            />
          ))}
        </ul>
      )}

      {loans.length > PAGE_SIZE && (
        <Pagination
          currentPage={safePage}
          totalPages={totalPages}
          onPageChange={setPage}
          totalElements={loans.length}
          pageSize={PAGE_SIZE}
        />
      )}

      <ConversationDrawer
        open={!!conversationTarget}
        onClose={() => setConversationTarget(null)}
        transaction={conversationTarget}
        onDataChanged={handleDataChanged}
      />
    </div>
  )
}