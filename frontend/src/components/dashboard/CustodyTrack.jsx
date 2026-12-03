import React, { useEffect, useMemo, useState } from 'react'
import Button from '../ui/Button'
import Spinner from '../ui/Spinner'
import EvidenceTimeline from './EvidenceTimeline'
import BeforeAfterComparison from './BeforeAfterComparison'
import { useApp } from '../../contexts/AppContext'
import { useAuth } from '../../contexts/AuthContext'
import { useCommunity } from '../../contexts/CommunityContext'
import { requestService } from '../../services'

const STAGES = [
  { key: 'requested', label: 'Requested', statuses: ['PENDING', 'COUNTER_OFFERED'] },
  { key: 'approved', label: 'Approved', statuses: ['APPROVED'] },
  { key: 'handover', label: 'Handover', statuses: ['AWAITING_HANDOVER', 'HANDOVER_CONFIRMED'] },
  { key: 'active', label: 'Active Loan', statuses: ['ACTIVE'] },
  {
    key: 'return',
    label: 'Return',
    statuses: ['RETURN_INITIATED', 'RETURN_REPORTED', 'RETURN_PENDING', 'RETURN_CONFIRMED'],
  },
  { key: 'completed', label: 'Completed', statuses: ['COMPLETED'] },
]

const STAGE_INDEX = STAGES.reduce((map, stage, index) => {
  stage.statuses.forEach((status) => {
    map[status] = index
  })
  return map
}, {})

// Non-happy-path states keep their place in the ledger rather than vanishing
// from the track. DISPUTED / RESOLVED are accepted for forward compatibility
// with dispute-sourced states; the current backend emits the *_DISPUTED forms.
const BRANCHES = {
  REJECTED: {
    index: 0,
    tone: 'terracotta',
    stamp: 'Branched · Rejected',
    note: 'The owner declined this request. The item was returned to available inventory.',
  },
  CANCELLED: {
    index: 0,
    tone: 'terracotta',
    stamp: 'Branched · Cancelled',
    note: 'The borrower withdrew this request before handover.',
  },
  EXPIRED: {
    index: 0,
    tone: 'terracotta',
    stamp: 'Branched · Expired',
    note: 'The reservation window passed before pickup, so the unit was released.',
  },
  HANDOVER_DISPUTED: {
    index: 2,
    tone: 'terracotta',
    stamp: 'Paused · Handover dispute',
    note: 'Non-receipt was reported during the handover window. The item is back in inventory.',
  },
  RETURN_DISPUTED: {
    index: 4,
    tone: 'terracotta',
    stamp: 'Paused · Return dispute',
    note: 'The handback is contested. The loan is frozen for review.',
  },
  DISPUTED: {
    index: 4,
    tone: 'terracotta',
    stamp: 'Paused · Dispute',
    note: 'This custody transfer is paused while the dispute is reviewed.',
  },
  RESOLVED: {
    index: 5,
    tone: 'neutral',
    stamp: 'Closed · Resolved',
    note: 'A manager recorded a decision. The evidence record remains available below.',
  },
}

const DISPUTE_STATES = new Set(['HANDOVER_DISPUTED', 'RETURN_DISPUTED', 'DISPUTED'])

function formatDate(iso) {
  if (!iso) return ''
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

/**
 * Reusable six-stage custody ledger for a transaction.
 *
 * Happy-path stages map from the backend TransactionStatus names. Any terminal
 * or disputed status keeps its stage position and opens a stamped branch panel
 * instead of pretending the linear path continued. Dispute evidence and, for a
 * non-participant manager, resolution stay inline in the normal document flow.
 */
export default function CustodyTrack({ transaction, refreshKey = 0, onResolved }) {
  const { showToast } = useApp()
  const { user } = useAuth()
  const { isManager } = useCommunity()
  const [showEvidence, setShowEvidence] = useState(false)
  const [evidence, setEvidence] = useState([])
  const [evidenceLoading, setEvidenceLoading] = useState(false)
  const [evidenceError, setEvidenceError] = useState('')
  const [outcome, setOutcome] = useState('FAVOR_BORROWER')
  const [unitCondition, setUnitCondition] = useState('INTACT')
  const [freeUnit, setFreeUnit] = useState(true)
  const [note, setNote] = useState('')
  const [resolutionError, setResolutionError] = useState('')
  const [resolving, setResolving] = useState(false)
  const [localRefresh, setLocalRefresh] = useState(0)

  const state = transaction?.state
  const branch = BRANCHES[state] || null
  const activeIndex = branch ? branch.index : STAGE_INDEX[state] ?? 0
  const isParticipant =
    !!transaction && (user?.id === transaction.borrowerId || user?.id === transaction.lenderId)
  const managerReview =
    !!transaction && DISPUTE_STATES.has(state) && isManager(transaction.communityId) && !isParticipant
  const showBranchDetail = showEvidence || managerReview

  const stageMeta = useMemo(
    () =>
      STAGES.map((stage, index) => ({
        ...stage,
        complete: index < activeIndex || (!branch && index === activeIndex && state === 'COMPLETED'),
        current: !branch && index === activeIndex,
        branched: !!branch && index === branch.index,
      })),
    [activeIndex, branch, state]
  )

  useEffect(() => {
    setShowEvidence(false)
    setEvidence([])
    setEvidenceError('')
    setOutcome('FAVOR_BORROWER')
    setUnitCondition('INTACT')
    setFreeUnit(true)
    setNote('')
    setResolutionError('')
  }, [transaction?.id, state])

  useEffect(() => {
    if (!transaction?.id || !branch) return

    let active = true
    setEvidenceLoading(true)
    setEvidenceError('')
    requestService
      .getEvidence(transaction.id)
      .then((data) => {
        if (active) setEvidence(Array.isArray(data) ? data : [])
      })
      .catch((err) => {
        if (active) setEvidenceError(err?.message || 'Could not load dispute evidence')
      })
      .finally(() => {
        if (active) setEvidenceLoading(false)
      })

    return () => {
      active = false
    }
  }, [transaction?.id, branch, refreshKey, localRefresh])

  const handleResolve = async (event) => {
    event.preventDefault()
    const trimmed = note.trim()
    if (!trimmed) {
      setResolutionError('A resolution note is required.')
      return
    }

    const payload = { outcome, resolutionNote: trimmed }
    if (state === 'RETURN_DISPUTED' || state === 'DISPUTED') {
      payload.unitCondition = unitCondition
      payload.freeUnit = freeUnit
    }

    setResolving(true)
    setResolutionError('')
    try {
      await requestService.resolveDispute(transaction.id, payload)
      showToast('Dispute resolved', 'success')
      setNote('')
      setLocalRefresh((value) => value + 1)
      onResolved?.()
    } catch (err) {
      setResolutionError(err?.message || 'Could not resolve the dispute')
      showToast(err?.message || 'Could not resolve the dispute', 'danger')
    } finally {
      setResolving(false)
    }
  }

  if (!transaction) return null

  return (
    <section className="custody-track" aria-label="Custody track">
      <ol className="custody-steps">
        {stageMeta.map((stage) => (
          <li
            key={stage.key}
            className={[
              'custody-step',
              stage.complete ? 'is-complete' : '',
              stage.current ? 'is-current' : '',
              stage.branched ? 'is-branched' : '',
            ]
              .filter(Boolean)
              .join(' ')}
            aria-current={stage.current || stage.branched ? 'step' : undefined}
          >
            <span className="custody-step-marker" aria-hidden="true">
              {stage.complete ? <i className="bi bi-check" /> : stage.branched ? '!' : null}
            </span>
            <span className="custody-step-label">{stage.label}</span>
          </li>
        ))}
      </ol>

      {branch && (
        <div className={`custody-branch custody-branch--${branch.tone}`}>
          <div className="custody-branch-head">
            <span className={`ledger-stamp ledger-stamp--${branch.tone}`}>{branch.stamp}</span>
            <p className="custody-branch-note">{branch.note}</p>
          </div>

          <button
            type="button"
            className="custody-evidence-toggle"
            aria-expanded={showBranchDetail}
            onClick={() => setShowEvidence((value) => !value)}
          >
            <i className="bi bi-images" aria-hidden="true" />
            {showBranchDetail ? 'Hide evidence record' : 'View dispute evidence'}
          </button>

          {showBranchDetail && (
            <div className="custody-branch-detail">
              {evidenceLoading ? (
                <div className="custody-branch-status">
                  <Spinner />
                </div>
              ) : evidenceError ? (
                <p className="field-error" role="alert">
                  {evidenceError}
                </p>
              ) : (
                <>
                  <EvidenceTimeline evidence={evidence} />
                  <BeforeAfterComparison evidence={evidence} />
                  {transaction.returnDisputedAt && (
                    <p className="custody-branch-date">
                      Dispute recorded {formatDate(transaction.returnDisputedAt)}
                    </p>
                  )}
                </>
              )}

              {managerReview && (
                <form className="custody-resolution" onSubmit={handleResolve}>
                  <p className="custody-resolution-title">Resolve this dispute</p>
                  <div className="custody-resolution-grid">
                    <label className="custody-resolution-field" htmlFor="custody-resolution-outcome">
                      <span>Decision</span>
                      <select
                        id="custody-resolution-outcome"
                        value={outcome}
                        onChange={(event) => setOutcome(event.target.value)}
                      >
                        <option value="FAVOR_BORROWER">Favor borrower</option>
                        <option value="FAVOR_LENDER">Favor lender</option>
                        <option value="REOPEN">Reopen loan</option>
                      </select>
                    </label>

                    {(state === 'RETURN_DISPUTED' || state === 'DISPUTED') && (
                      <>
                        <label className="custody-resolution-field" htmlFor="custody-resolution-condition">
                          <span>Unit condition</span>
                          <select
                            id="custody-resolution-condition"
                            value={unitCondition}
                            onChange={(event) => setUnitCondition(event.target.value)}
                          >
                            <option value="INTACT">Intact</option>
                            <option value="LOST">Lost</option>
                            <option value="DAMAGED">Damaged</option>
                          </select>
                        </label>
                        <label className="custody-resolution-check" htmlFor="custody-resolution-free-unit">
                          <input
                            id="custody-resolution-free-unit"
                            type="checkbox"
                            checked={freeUnit}
                            onChange={(event) => setFreeUnit(event.target.checked)}
                          />
                          Release an intact unit back to availability
                        </label>
                      </>
                    )}
                  </div>

                  <label className="custody-resolution-field" htmlFor="custody-resolution-note">
                    <span>Resolution note (required)</span>
                    <textarea
                      id="custody-resolution-note"
                      rows={3}
                      maxLength={1000}
                      placeholder="Explain the evidence and the decision..."
                      value={note}
                      onChange={(event) => setNote(event.target.value)}
                    />
                  </label>

                  {resolutionError && (
                    <p className="field-error" role="alert">
                      {resolutionError}
                    </p>
                  )}

                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    loading={resolving}
                    disabled={!note.trim()}
                  >
                    <i className="bi bi-shield-check" aria-hidden="true" />
                    Resolve dispute
                  </Button>
                </form>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  )
}
