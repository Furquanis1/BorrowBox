import React, { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useApp } from '../../contexts/AppContext'
import { useWorkspaceDrawer } from '../../hooks/useWorkspaceDrawer'
import { useAsync } from '../../hooks/useAsync'
import { requestService, waitlistService } from '../../services'
import EmptyState from '../../components/ui/EmptyState'
import Spinner from '../../components/ui/Spinner'
import Button from '../../components/ui/Button'
import CounterOfferDrawer from '../../components/dashboard/CounterOfferDrawer'
import ConversationDrawer from '../../components/dashboard/ConversationDrawer'
import Pagination from '../../components/Pagination'

const PAGE_SIZE = 8

// V2.5.2: the four open request states are unchanged. EXPIRED is added so a
// lapsed reservation stays visible to both parties instead of silently
// vanishing from the page -- otherwise the EXPIRED badge and the
// reservationExpired suppression below could never be reached. EXPIRED is
// terminal, so it renders with no action controls.
const REQUEST_STATES = new Set([
  'PENDING',
  'COUNTER_OFFERED',
  'APPROVED',
  'AWAITING_HANDOVER',
  'EXPIRED',
])

const STATE_BADGE = {
  PENDING: 'badge-warning',
  APPROVED: 'badge-success',
  REJECTED: 'badge-neutral',
  COUNTER_OFFERED: 'badge-info',
  CANCELLED: 'badge-neutral',
  AWAITING_HANDOVER: 'badge-info',
  ACTIVE: 'badge-teal',
  RETURN_INITIATED: 'badge-warning',
  COMPLETED: 'badge-neutral',
  EXPIRED: 'badge-danger',
}

const STATE_LABEL = {
  PENDING: 'Pending',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  COUNTER_OFFERED: 'Counter-offered',
  CANCELLED: 'Cancelled',
  AWAITING_HANDOVER: 'Awaiting handover',
  ACTIVE: 'On loan',
  RETURN_INITIATED: 'Return in progress',
  COMPLETED: 'Completed',
  EXPIRED: 'Expired',
}

const CONVERSATION_LABEL = {
  PENDING: 'Conversation',
  COUNTER_OFFERED: 'Conversation',
  APPROVED: 'Discuss pickup',
  AWAITING_HANDOVER: 'Discuss pickup',
}

function formatCardDate(iso) {
  if (!iso) return ''
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

function TransactionCard({
  transaction,
  role,
  busy,
  onApprove,
  onApproveAndStage,
  onReject,
  onCounterOffer,
  onAcceptCounter,
  onCancel,
  onStageHandover,
  onConfirmHandover,
  onConversation,
  onOpenWorkspace,
}) {
  const state = transaction.state
  const isMine = role === 'mine'
  const agreed = ['APPROVED', 'AWAITING_HANDOVER', 'ACTIVE', 'RETURN_INITIATED'].includes(state)
  // V2.5.2: the backend releases the unit when it sweeps the expiry, but until
  // that sweep runs reservationHeld can still be true on a lapsed
  // reservation. Never tell a user a unit is being held for them once the
  // deadline has passed.
  const reservationHint =
    transaction.reservationExpired
      ? null
      : transaction.reservationHeld
        ? state === 'ACTIVE' || state === 'RETURN_INITIATED'
          ? 'A unit is with the borrower.'
          : state === 'APPROVED'
            ? 'A unit is reserved for you.'
            : 'A unit is reserved while the request is open.'
        : null

  return (
    <li className="transaction-card">
      <div className="transaction-card-head">
        <div className="workspace-card-identity">
          <div className="transaction-card-main">
            <h3>{transaction.title}</h3>
            <p className="transaction-card-subline">
              {isMine
                ? `${transaction.lenderName} · ${transaction.communityName}`
                : `${transaction.borrowerName} · ${transaction.communityName}`}
            </p>
            <p className="transaction-card-terms">
              &ldquo;{agreed ? transaction.agreedPurpose : transaction.purpose}&rdquo;
              {' · '}
              {agreed
                ? `${transaction.agreedDurationDays} days`
                : `${transaction.requestedDurationDays} days requested`}
            </p>
          </div>
          <div className="workspace-card-meta">
            <span className="workspace-role-chip">{isMine ? 'Borrower' : 'Lender'}</span>
            {formatCardDate(transaction.createdAt) && (
              <span className="workspace-date-chip">{formatCardDate(transaction.createdAt)}</span>
            )}
          </div>
        </div>
        <span className={`badge ${STATE_BADGE[state] || 'badge-neutral'}`}>
          {STATE_LABEL[state] || state}
          <i className="bi bi-circle-fill transaction-reservation-dot" aria-hidden="true" />
        </span>
      </div>

      {transaction.decisionNote && (
        <p className="transaction-card-note">{transaction.decisionNote}</p>
      )}

      {!isMine && state === 'PENDING' && transaction.borrowerNote && (
        <p className="transaction-card-note">
          <em>Borrower note:</em> {transaction.borrowerNote}
        </p>
      )}

      {state === 'COUNTER_OFFERED' && (
        <p className="transaction-card-counter">
          The owner offered {transaction.counterDurationDays} days
          {transaction.counterNote ? ` — "${transaction.counterNote}"` : ''}.{' '}
          {isMine ? 'You can accept it or cancel your request.' : 'Waiting for the borrower to reply.'}
        </p>
      )}

      {(state === 'APPROVED' || state === 'AWAITING_HANDOVER') && (
        <p className="transaction-card-note">
          Agreed for {transaction.agreedDurationDays} days (from{' '}
          {transaction.agreedAt ? new Date(transaction.agreedAt).toLocaleDateString() : ''}).
        </p>
      )}

      {(state === 'ACTIVE' || state === 'RETURN_INITIATED') && (
        <p className="transaction-card-note">
          Loan started {transaction.startedAt ? new Date(transaction.startedAt).toLocaleDateString() : ''} · agreed for{' '}
          {transaction.agreedDurationDays} days.
        </p>
      )}

      {state === 'COMPLETED' && (
        <p className="transaction-card-note">
          Completed {transaction.completedAt ? new Date(transaction.completedAt).toLocaleDateString() : ''}.
        </p>
      )}

      {state === 'EXPIRED' && (
        <p className="transaction-card-note">
          The reservation window passed before pickup, so this request was closed and any reserved
          unit was released.
        </p>
      )}

      {reservationHint && <p className="transaction-card-reservation">{reservationHint}</p>}

      <div className="transaction-card-actions">
        <Button variant="outline" size="sm" onClick={() => onConversation()}>
          <i className="bi bi-chat-dots" aria-hidden="true" />
          {CONVERSATION_LABEL[state] || 'Conversation'}
        </Button>

        <Button variant="ghost" size="sm" onClick={() => onOpenWorkspace?.()}>
          <i className="bi bi-diagram-3" aria-hidden="true" />
          Open workspace
        </Button>

        {!isMine && state === 'PENDING' && (
          <>
            <Button variant="primary" size="sm" loading={busy === 'approve'} onClick={() => onApprove()}>
              <i className="bi bi-check-lg" aria-hidden="true" />
              Approve
            </Button>
            <Button
              variant="primary"
              size="sm"
              loading={busy === 'approveStage'}
              onClick={() => onApproveAndStage()}
            >
              <i className="bi bi-calendar-check" aria-hidden="true" />
              Approve &amp; set pickup
            </Button>
            <Button variant="outline" size="sm" loading={busy === 'counter'} onClick={() => onCounterOffer()}>
              <i className="bi bi-arrow-repeat" aria-hidden="true" />
              Counter-offer
            </Button>
            <Button variant="outline" size="sm" loading={busy === 'reject'} onClick={() => onReject()}>
              <i className="bi bi-x-lg" aria-hidden="true" />
              Reject
            </Button>
          </>
        )}

        {isMine && state === 'COUNTER_OFFERED' && (
          <>
            <Button variant="primary" size="sm" loading={busy === 'accept'} onClick={() => onAcceptCounter()}>
              <i className="bi bi-check-lg" aria-hidden="true" />
              Accept counter-offer
            </Button>
            <Button variant="outline" size="sm" loading={busy === 'cancel'} onClick={() => onCancel()}>
              <i className="bi bi-x-lg" aria-hidden="true" />
              Cancel request
            </Button>
          </>
        )}

        {isMine && state === 'PENDING' && (
          <Button variant="outline" size="sm" loading={busy === 'cancel'} onClick={() => onCancel()}>
            <i className="bi bi-x-lg" aria-hidden="true" />
            Cancel request
          </Button>
        )}

        {state === 'APPROVED' && (
          <Button variant="primary" size="sm" loading={busy === 'stage'} onClick={() => onStageHandover()}>
            <i className="bi bi-hand-index-thumb" aria-hidden="true" />
            Schedule handover
          </Button>
        )}

        {state === 'AWAITING_HANDOVER' && (
          <>
            {!isMine && (
              <Button
                variant="primary"
                size="sm"
                loading={busy === 'confirmHandover'}
                onClick={() => onConfirmHandover()}
              >
                <i className="bi bi-box-arrow-down" aria-hidden="true" />
                Confirm handover
              </Button>
            )}
            {!isMine ? (
              <Button variant="outline" size="sm" loading={busy === 'cancel'} onClick={() => onCancel()}>
                <i className="bi bi-x-lg" aria-hidden="true" />
                Cancel
              </Button>
            ) : (
              <Button variant="outline" size="sm" loading={busy === 'cancel'} onClick={() => onCancel()}>
                <i className="bi bi-x-lg" aria-hidden="true" />
                Cancel booking
              </Button>
            )}
          </>
        )}
      </div>
    </li>
  )
}

function WaitlistCard({ entry, busy, onLeave }) {
  return (
    <li className="transaction-card waitlist-card">
      <div className="transaction-card-head">
        <div className="transaction-card-main">
          <h3>{entry.assetTitle}</h3>
          <p className="transaction-card-subline">{entry.communityName}</p>
          <p className="transaction-card-terms">
            &ldquo;{entry.purpose}&rdquo; · {entry.requestedDurationDays} days requested
          </p>
        </div>
        <span className="badge badge-info">Position #{entry.position}</span>
      </div>
      <p className="transaction-card-note">
        Waiting since {new Date(entry.createdAt).toLocaleDateString()}. You&apos;ll be promoted
        automatically when a unit is released.
      </p>
      <div className="transaction-card-actions">
        <Button variant="outline" size="sm" loading={busy === 'leave'} onClick={() => onLeave()}>
          <i className="bi bi-x-lg" aria-hidden="true" />
          Leave waitlist
        </Button>
      </div>
    </li>
  )
}

const EmptyRequests = ({ title, description, icon, stamp = 'Requests ledger' }) => (
  <EmptyState
    className="ledger-empty-state"
    stamp={stamp}
    icon={icon}
    title={title}
    description={description}
  />
)

export default function RequestsPage() {
  const { showToast, triggerRefresh } = useApp()
  const { openTx } = useWorkspaceDrawer()
  const [tab, setTab] = useState('incoming')
  const [page, setPage] = useState(0)
  const [busy, setBusy] = useState(null)
  const [counterTarget, setCounterTarget] = useState(null)
  const [conversationTarget, setConversationTarget] = useState(null)
  const [searchParams, setSearchParams] = useSearchParams()
  const txParam = searchParams.get('tx')
  const drawerSurface = searchParams.get('surface')

  useEffect(() => {
    setPage(0)
  }, [tab])

  const fetchIncoming = useCallback(() => requestService.getLendRequests(), [])
  const fetchMine = useCallback(() => requestService.getMine(), [])
  const fetchWaitlist = useCallback(() => waitlistService.getMine(), [])

  const incomingState = useAsync(fetchIncoming, [])
  const mineState = useAsync(fetchMine, [])
  const waitlistState = useAsync(fetchWaitlist, [])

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

    const incomingMatch = (incomingState.data || []).find(
      (transaction) => String(transaction.id) === String(txParam)
    )
    if (incomingMatch) {
      setTab('incoming')
      setConversationTarget(incomingMatch)
      clearTxParam()
      return
    }

    const mineMatch = (mineState.data || []).find(
      (transaction) => String(transaction.id) === String(txParam)
    )
    if (mineMatch) {
      setTab('mine')
      setConversationTarget(mineMatch)
      clearTxParam()
      return
    }

    if (!incomingState.loading && !mineState.loading) clearTxParam()
  }, [
    txParam,
    drawerSurface,
    incomingState.data,
    incomingState.loading,
    mineState.data,
    mineState.loading,
    clearTxParam,
  ])

  const refreshAll = async () => {
    triggerRefresh()
    await Promise.allSettled([
      incomingState.reload(),
      mineState.reload(),
      waitlistState.reload(),
    ])
  }

  const run = async (task, successMessage) => {
    setBusy(task.key)
    try {
      await task.run()
      showToast(successMessage)
      await refreshAll()
    } catch (err) {
      showToast(err?.message || 'Action failed', 'error')
    } finally {
      setBusy(null)
    }
  }

  const incoming = (incomingState.data || []).filter((t) => REQUEST_STATES.has(t.state))
  const mine = (mineState.data || []).filter((t) => REQUEST_STATES.has(t.state))
  const waiting = waitlistState.data || []
  const loading = incomingState.loading || mineState.loading || waitlistState.loading
  const loadError = incomingState.error || mineState.error || waitlistState.error

  const requestCards = tab === 'incoming' ? incoming : mine
  const role = tab === 'incoming' ? 'lender' : 'mine'
  const listForTab = tab === 'waiting' ? waiting : requestCards
  const totalPages = Math.max(1, Math.ceil(listForTab.length / PAGE_SIZE))
  const safePage = Math.min(page, totalPages - 1)
  const pagedList = listForTab.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE)

  const handleLeave = (entryId) =>
    run(
      { key: 'leave', run: () => waitlistService.leave(entryId) },
      'You left the waitlist.'
    )

  const handleCounterSubmitted = async () => {
    setCounterTarget(null)
    showToast('Counter-offer sent to the borrower.')
    await refreshAll()
  }

  if (loading && requestCards.length === 0 && waiting.length === 0) {
    return (
      <div className="requests-page request-inbox">
        <Spinner />
      </div>
    )
  }

  if (loadError && requestCards.length === 0 && waiting.length === 0) {
    return (
      <div className="requests-page request-inbox">
        <EmptyRequests
          stamp="Ledger unavailable"
          icon="bi-exclamation-triangle"
          title="Could not load requests"
          description={loadError.message}
        />
      </div>
    )
  }

  return (
    <div className="requests-page request-inbox">
      <header className="requests-header">
        <h2>Requests</h2>
        <p>Negotiate a borrow with the people around you.</p>
      </header>

      <div className="requests-tabs" role="tablist" aria-label="Request view">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'incoming'}
          className={`requests-tab${tab === 'incoming' ? ' active' : ''}`}
          onClick={() => setTab('incoming')}
        >
          Incoming
          <span className="requests-tab-count">{incoming.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'mine'}
          className={`requests-tab${tab === 'mine' ? ' active' : ''}`}
          onClick={() => setTab('mine')}
        >
          My requests
          <span className="requests-tab-count">{mine.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'waiting'}
          className={`requests-tab${tab === 'waiting' ? ' active' : ''}`}
          onClick={() => setTab('waiting')}
        >
          Waiting
          <span className="requests-tab-count">{waiting.length}</span>
        </button>
      </div>

      {tab === 'waiting' ? (
        waiting.length === 0 ? (
          <EmptyRequests
            stamp="Waiting ledger"
            icon="bi-clock-history"
            title="Not waiting on anything"
            description="Join a waitlist from a community Explore page when an item has no available units."
          />
        ) : (
          <ul className="transaction-list">
            {pagedList.map((entry) => (
              <WaitlistCard
                key={entry.id}
                entry={entry}
                busy={busy}
                onLeave={() => handleLeave(entry.id)}
              />
            ))}
          </ul>
        )
      ) : requestCards.length === 0 ? (
        tab === 'incoming' ? (
          <EmptyRequests
            stamp="Incoming ledger"
            icon="bi-inbox"
            title="No incoming requests"
            description="Borrow requests for your assets will show up here."
          />
        ) : (
          <EmptyRequests
            stamp="Requests ledger"
            icon="bi-send"
            title="No requests yet"
            description="Ask for a listed item from a community Explore page."
          />
        )
      ) : (
        <ul className="transaction-list">
          {pagedList.map((transaction) => (
            <TransactionCard
              key={transaction.id}
              transaction={transaction}
              role={role}
              busy={busy}
              onApprove={() =>
                run({ key: 'approve', run: () => requestService.approve(transaction.id) }, 'Request approved')
              }
              onApproveAndStage={() =>
                run(
                  {
                    key: 'approveStage',
                    run: async () => {
                      await requestService.approve(transaction.id)
                      await requestService.stageHandover(transaction.id)
                    },
                  },
                  'Approved. Pickup scheduled.'
                )
              }
              onReject={() =>
                run({ key: 'reject', run: () => requestService.reject(transaction.id) }, 'Request rejected')
              }
              onCounterOffer={() => setCounterTarget(transaction)}
              onAcceptCounter={() =>
                run({ key: 'accept', run: () => requestService.acceptCounter(transaction.id) }, 'Counter-offer accepted')
              }
              onCancel={() =>
                run({ key: 'cancel', run: () => requestService.cancel(transaction.id) }, 'Request cancelled')
              }
              onStageHandover={() =>
                run({ key: 'stage', run: () => requestService.stageHandover(transaction.id) }, 'Handover scheduled')
              }
              onConfirmHandover={() =>
                run({ key: 'confirmHandover', run: () => requestService.confirmHandover(transaction.id) }, 'Loan started')
              }
              onConversation={() => setConversationTarget(transaction)}
              onOpenWorkspace={() => openTx(transaction.id)}
            />
          ))}
        </ul>
      )}

      {listForTab.length > PAGE_SIZE && (
        <Pagination
          currentPage={safePage}
          totalPages={totalPages}
          onPageChange={setPage}
          totalElements={listForTab.length}
          pageSize={PAGE_SIZE}
        />
      )}

      <CounterOfferDrawer
        open={!!counterTarget}
        onClose={() => setCounterTarget(null)}
        transaction={counterTarget}
        onSubmitted={handleCounterSubmitted}
      />

      <ConversationDrawer
        open={!!conversationTarget}
        onClose={() => setConversationTarget(null)}
        transaction={conversationTarget}
        onDataChanged={refreshAll}
      />
    </div>
  )
}