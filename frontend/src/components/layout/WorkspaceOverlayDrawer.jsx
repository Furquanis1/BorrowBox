import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useMatch } from 'react-router-dom'
import Drawer from '../ui/Drawer'
import Button from '../ui/Button'
import Spinner from '../ui/Spinner'
import EmptyState from '../ui/EmptyState'
import RequestDrawer from '../dashboard/RequestDrawer'
import CustodyTrack from '../dashboard/CustodyTrack'
import { useApp } from '../../contexts/AppContext'
import { useAuth } from '../../contexts/AuthContext'
import { useAsync } from '../../hooks/useAsync'
import { useWorkspaceDrawer } from '../../hooks/useWorkspaceDrawer'
import { assetService, listingService, requestService } from '../../services'

const UPLOAD_LABELS = {
  LENDER_HANDOVER: 'Upload handover evidence',
  BORROWER_PRE_RETURN: 'Upload before-return evidence',
  BORROWER_RETURN_HANDOVER: 'Upload handover evidence',
}

/**
 * One URL-synced drawer for the connected workspace flows.
 *
 * `scope="community"` is mounted once by CommunityPageLayout (catalog item
 * previews and community transaction deep links). `scope="me"` is mounted once
 * by AppShell for /me requests/loans and notification deep links, so the two
 * instances can never be active on the same route.
 */
export default function WorkspaceOverlayDrawer({ scope = 'community' }) {
  const location = useLocation()
  const communityMatch = useMatch('/communities/:communityId/*')
  const { itemId, txId, from, surface, openItem, openTx, close } = useWorkspaceDrawer()

  // Community routes own the workspace overlay for `?item` / `?tx`. On /me the
  // bare `?tx=` contract remains the legacy ConversationDrawer fallback; only
  // notification-driven deep links opt in with `surface=overlay`.
  const inScope =
    scope === 'community'
      ? Boolean(communityMatch)
      : /^\/me\/(requests|loans)\/?$/.test(location.pathname) && surface === 'overlay'
  const { showToast, triggerRefresh } = useApp()
  const { user } = useAuth()

  const communityId = communityMatch?.params?.communityId
  const [busy, setBusy] = useState(null)
  const [actionError, setActionError] = useState('')
  const [counterOpen, setCounterOpen] = useState(false)
  const [counterDuration, setCounterDuration] = useState(3)
  const [counterNote, setCounterNote] = useState('')
  const [extensionOpen, setExtensionOpen] = useState(false)
  const [extensionDate, setExtensionDate] = useState('')
  const [extensionNote, setExtensionNote] = useState('')
  const [evidenceRefresh, setEvidenceRefresh] = useState(0)

  const lenderHandoverRef = useRef(null)
  const preReturnRef = useRef(null)
  const returnHandoverRef = useRef(null)
  const uploadRefs = useMemo(
    () => ({
      LENDER_HANDOVER: lenderHandoverRef,
      BORROWER_PRE_RETURN: preReturnRef,
      BORROWER_RETURN_HANDOVER: returnHandoverRef,
    }),
    []
  )

  const fetchItem = useCallback(async () => {
    if (!inScope || !itemId) return null

    // Borrowers can read a community's listings but not the owner-only
    // /assets/{id} and /assets/{id}/listings endpoints. Resolve the item from
    // the active community catalog first so the request/waitlist drawer opens
    // for every member, not just the owner.
    const communityListings = communityId
      ? await listingService.getCommunityListings(communityId).catch(() => [])
      : []
    const fromCommunity = (Array.isArray(communityListings) ? communityListings : []).find(
      (listing) => String(listing.assetId) === String(itemId) || String(listing.id) === String(itemId)
    )

    if (fromCommunity) {
      return {
        asset: null,
        listings: communityListings,
        listing: {
          ...fromCommunity,
          title: fromCommunity.title || 'Untitled item',
          description: fromCommunity.description,
          availableUnits: fromCommunity.availableUnits ?? 0,
          communityName: fromCommunity.communityName || 'Community',
        },
      }
    }

    // Fallback for direct asset previews that are not in the active catalog.
    const [assetResult, listingsResult] = await Promise.allSettled([
      assetService.getAsset(itemId),
      listingService.getAssetListings(itemId),
    ])
    const asset = assetResult.status === 'fulfilled' ? assetResult.value : null
    const rawListings = listingsResult.status === 'fulfilled' ? listingsResult.value : []
    const listings = Array.isArray(rawListings) ? rawListings : []
    const preferred =
      listings.find((listing) => String(listing.communityId) === String(communityId)) ||
      listings[0] ||
      null

    const listing = preferred
      ? {
          ...preferred,
          title: preferred.title || asset?.title || 'Untitled item',
          description: preferred.description || asset?.description,
          availableUnits: preferred.availableUnits ?? asset?.availableUnits ?? 0,
          communityName: preferred.communityName || 'Community',
        }
      : asset
        ? {
            id: asset.id,
            assetId: asset.id,
            title: asset.title || 'Untitled item',
            description: asset.description,
            availableUnits: asset.availableUnits ?? 0,
            communityName: 'Community',
          }
        : null

    return { asset, listings, listing }
  }, [inScope, itemId, communityId])

  const fetchTransaction = useCallback(() => {
    if (!inScope || !txId) return Promise.resolve(null)
    return requestService.get(txId)
  }, [inScope, txId])

  const backItemId = txId && from?.startsWith('item:') ? from.slice('item:'.length) : null
  const fetchBackItem = useCallback(() => {
    if (!inScope || !backItemId) return Promise.resolve(null)
    return assetService.getAsset(backItemId).catch(() => null)
  }, [inScope, backItemId])

  const itemState = useAsync(fetchItem, [inScope, itemId, communityId])
  const txState = useAsync(fetchTransaction, [inScope, txId])
  const backItemState = useAsync(fetchBackItem, [inScope, backItemId])

  const item = itemState.data?.listing || null
  const transaction = txState.data || null
  const itemMode = !!itemId && !txId
  const txMode = !!txId
  const waitlistMode = !!item && Number(item.availableUnits) <= 0

  useEffect(() => {
    setActionError('')
    setCounterOpen(false)
    setCounterNote('')
    setExtensionOpen(false)
    setExtensionDate('')
    setExtensionNote('')
    setBusy(null)
  }, [txId])

  useEffect(() => {
    if (transaction?.requestedDurationDays) setCounterDuration(transaction.requestedDurationDays)
  }, [transaction?.requestedDurationDays])

  const runAction = useCallback(
    async (key, action, message) => {
      setBusy(key)
      setActionError('')
      try {
        await action()
        showToast(message, 'success')
        triggerRefresh()
        await txState.reload().catch(() => null)
      } catch (err) {
        const error = err?.message || 'Action failed'
        setActionError(error)
        showToast(error, 'error')
      } finally {
        setBusy(null)
      }
    },
    [showToast, triggerRefresh, txState]
  )

  const handleItemSubmitted = useCallback(
    async (result) => {
      if (waitlistMode) {
        showToast(
          `You are #${result?.position || 1} in the waitlist. You'll be promoted when a unit is released.`,
          'success'
        )
        triggerRefresh()
        close()
        return
      }

      showToast('Request sent. The owner will see it in their lend requests.', 'success')
      triggerRefresh()
      const createdId = result?.id ?? result?.transactionId
      if (createdId != null) openTx(createdId, { from: `item:${itemId}`, replace: true })
      else close()
    },
    [waitlistMode, showToast, triggerRefresh, close, openTx, itemId]
  )

  const handleBack = useCallback(() => {
    if (txId && from?.startsWith('item:')) {
      openItem(from.slice('item:'.length), { replace: true })
      return
    }
    if (itemId && from?.startsWith('tx:')) {
      openTx(from.slice('tx:'.length), { replace: true })
      return
    }
    close()
  }, [txId, itemId, from, openItem, openTx, close])

  const backLabel = useMemo(() => {
    if (txId && from?.startsWith('item:')) {
      return `Back to ${backItemState.data?.title || 'item preview'}`
    }
    if (itemId && from?.startsWith('tx:')) {
      return `Back to transaction #${from.slice('tx:'.length)}`
    }
    return ''
  }, [txId, itemId, from, backItemState.data?.title])

  const handleUpload = useCallback(
    async (type, file) => {
      if (!file || !transaction) return
      await runAction(
        `upload:${type}`,
        () => requestService.uploadEvidence(transaction.id, type, file),
        'Evidence uploaded'
      )
      setEvidenceRefresh((value) => value + 1)
    },
    [transaction, runAction]
  )

  const handleCounterSubmit = async (event) => {
    event.preventDefault()
    if (!transaction) return
    const duration = Number(counterDuration)
    if (!duration || duration < 1 || duration > 30) {
      setActionError('Duration must be between 1 and 30 days.')
      return
    }
    await runAction(
      'counter',
      () =>
        requestService.counterOffer(transaction.id, {
          requestedDurationDays: duration,
          note: counterNote.trim() || undefined,
        }),
      'Counter-offer sent'
    )
    setCounterOpen(false)
    setCounterNote('')
  }

  const handleExtensionSubmit = async (event) => {
    event.preventDefault()
    if (!transaction) return
    if (!extensionDate) {
      setActionError('Choose a proposed return date.')
      return
    }
    await runAction(
      'extensionRequest',
      () =>
        requestService.requestExtension(transaction.id, {
          newDueAt: extensionDate,
          note: extensionNote.trim() || null,
        }),
      'Extension requested'
    )
    setExtensionOpen(false)
    setExtensionNote('')
  }

  const state = transaction?.state
  const isBorrower = !!transaction && user?.id === transaction.borrowerId
  const isLender = !!transaction && user?.id === transaction.lenderId

  let primaryAction = null
  const secondaryActions = []
  const uploadSlots = []

  if (transaction) {
    if (state === 'PENDING') {
      if (isLender) {
        primaryAction = {
          key: 'approve',
          label: 'Approve',
          icon: 'bi-check-lg',
          run: () => runAction('approve', () => requestService.approve(transaction.id), 'Request approved'),
        }
        secondaryActions.push({
          key: 'reject',
          label: 'Decline',
          icon: 'bi-x-lg',
          variant: 'outline',
          run: () => runAction('reject', () => requestService.reject(transaction.id), 'Request declined'),
        })
        secondaryActions.push({
          key: 'counter',
          label: 'Counter-offer',
          icon: 'bi-arrow-repeat',
          variant: 'outline',
          run: () => setCounterOpen((value) => !value),
        })
      } else if (isBorrower) {
        secondaryActions.push({
          key: 'cancel',
          label: 'Cancel request',
          icon: 'bi-x-lg',
          variant: 'outline',
          run: () => runAction('cancel', () => requestService.cancel(transaction.id), 'Request cancelled'),
        })
      }
    } else if (state === 'COUNTER_OFFERED' && isBorrower) {
      primaryAction = {
        key: 'accept',
        label: 'Accept counter-offer',
        icon: 'bi-check-lg',
        run: () =>
          runAction('accept', () => requestService.acceptCounter(transaction.id), 'Counter-offer accepted'),
      }
      secondaryActions.push({
        key: 'cancel',
        label: 'Cancel request',
        icon: 'bi-x-lg',
        variant: 'outline',
        run: () => runAction('cancel', () => requestService.cancel(transaction.id), 'Request cancelled'),
      })
    } else if (state === 'APPROVED') {
      primaryAction = {
        key: 'stage',
        label: 'Schedule handover',
        icon: 'bi-calendar-check',
        run: () =>
          runAction('stage', () => requestService.stageHandover(transaction.id), 'Handover scheduled'),
      }
    } else if (state === 'AWAITING_HANDOVER') {
      if (isLender) {
        uploadSlots.push('LENDER_HANDOVER')
        primaryAction = {
          key: 'confirmHandover',
          label: 'Confirm handover',
          icon: 'bi-box-arrow-down',
          run: () =>
            runAction(
              'confirmHandover',
              () => requestService.confirmHandover(transaction.id),
              'Loan started'
            ),
        }
      } else if (isBorrower) {
        secondaryActions.push({
          key: 'cancel',
          label: 'Cancel booking',
          icon: 'bi-x-lg',
          variant: 'outline',
          run: () => runAction('cancel', () => requestService.cancel(transaction.id), 'Booking cancelled'),
        })
      }
    } else if (state === 'ACTIVE') {
      if (isBorrower && transaction.handoverWindowOpen && !transaction.borrowerConfirmedAt) {
        primaryAction = {
          key: 'confirmReceipt',
          label: 'Confirm receipt',
          icon: 'bi-check-circle',
          run: () =>
            runAction(
              'confirmReceipt',
              () => requestService.confirmReceipt(transaction.id),
              'Receipt confirmed'
            ),
        }
        secondaryActions.push({
          key: 'disputeHandover',
          label: 'Raise dispute',
          icon: 'bi-exclamation-triangle',
          variant: 'outline',
          run: () =>
            runAction(
              'disputeHandover',
              () => requestService.disputeHandover(transaction.id),
              'Handover dispute recorded'
            ),
        })
      } else if (isLender && transaction.extensionRequestPending) {
        primaryAction = {
          key: 'extensionAccept',
          label: 'Accept extension',
          icon: 'bi-check-lg',
          run: () =>
            runAction(
              'extensionAccept',
              () => requestService.acceptExtension(transaction.id),
              'Extension accepted'
            ),
        }
        secondaryActions.push({
          key: 'extensionReject',
          label: 'Decline extension',
          icon: 'bi-x-lg',
          variant: 'outline',
          run: () =>
            runAction(
              'extensionReject',
              () => requestService.rejectExtension(transaction.id),
              'Extension declined'
            ),
        })
      } else if (isBorrower && transaction.extensionCounterPending) {
        primaryAction = {
          key: 'extensionCounterAccept',
          label: 'Accept new due date',
          icon: 'bi-check-lg',
          run: () =>
            runAction(
              'extensionCounterAccept',
              () => requestService.acceptExtensionCounter(transaction.id),
              'Extension counter accepted'
            ),
        }
        secondaryActions.push({
          key: 'extensionCounterReject',
          label: 'Decline counter',
          icon: 'bi-x-lg',
          variant: 'outline',
          run: () =>
            runAction(
              'extensionCounterReject',
              () => requestService.rejectExtensionCounter(transaction.id),
              'Extension counter declined'
            ),
        })
      } else if (
        isBorrower &&
        transaction.borrowerConfirmedAt &&
        !transaction.extensionRequestPending &&
        !transaction.extensionCounterPending
      ) {
        primaryAction = {
          key: 'startReturn',
          label: 'Start return',
          icon: 'bi-arrow-90deg-left',
          run: () =>
            runAction('startReturn', () => requestService.initiateReturn(transaction.id), 'Return started'),
        }
        secondaryActions.push({
          key: 'extensionRequest',
          label: 'Request extension',
          icon: 'bi-clock-history',
          variant: 'outline',
          run: () => setExtensionOpen((value) => !value),
        })
      }
    } else if (state === 'RETURN_INITIATED' && isBorrower) {
      uploadSlots.push('BORROWER_PRE_RETURN', 'BORROWER_RETURN_HANDOVER')
      primaryAction = {
        key: 'reportHandback',
        label: "I've handed the item back",
        icon: 'bi-box-arrow-up',
        run: () =>
          runAction('reportHandback', () => requestService.reportHandback(transaction.id), 'Handback reported'),
      }
    } else if (state === 'RETURN_REPORTED' && isLender) {
      primaryAction = {
        key: 'confirmReceived',
        label: 'Confirm received',
        icon: 'bi-check-lg',
        run: () =>
          runAction('confirmReceived', () => requestService.confirmReturn(transaction.id), 'Return confirmed'),
      }
      secondaryActions.push({
        key: 'disputeReturn',
        label: 'Raise dispute',
        icon: 'bi-exclamation-triangle',
        variant: 'outline',
        run: () =>
          runAction(
            'disputeReturn',
            () => requestService.disputeReturn(transaction.id),
            'Return dispute recorded'
          ),
      })
    }
  }

  const footer = primaryAction ? (
    <div className="workspace-drawer-footer-actions">
      <Button
        variant="primary"
        block
        loading={busy === primaryAction.key}
        onClick={primaryAction.run}
      >
        <i className={`bi ${primaryAction.icon}`} aria-hidden="true" />
        {primaryAction.label}
      </Button>
    </div>
  ) : null

  if (!inScope) return null

  if (itemMode) {
    return (
      <RequestDrawer
        open
        onClose={close}
        listing={item}
        mode={waitlistMode ? 'waitlist' : 'request'}
        onSubmitted={handleItemSubmitted}
        backLabel={backLabel || undefined}
        onBack={backLabel ? handleBack : undefined}
      />
    )
  }

  if (!txMode) return null

  return (
    <Drawer
      open
      onClose={close}
      title={`Transaction #${txId}${transaction?.title ? ` · ${transaction.title}` : ''}`}
      className="transaction-workspace-drawer"
      backLabel={backLabel || undefined}
      onBack={backLabel ? handleBack : undefined}
      footer={footer}
    >
      {txState.loading && !transaction ? (
        <div className="workspace-drawer-status">
          <Spinner />
        </div>
      ) : txState.error || !transaction ? (
        <EmptyState
          icon="bi-exclamation-triangle"
          title="Transaction unavailable"
          description={txState.error?.message || 'This transaction could not be opened.'}
          action={
            <Button variant="outline" onClick={close}>
              Close
            </Button>
          }
        />
      ) : (
        <>
          <div className="workspace-transaction-head">
            <div>
              <span className="workspace-eyebrow">Custody workspace</span>
              <h3>{transaction.title || `Transaction #${transaction.id}`}</h3>
              <p>
                {transaction.communityName || 'Community'} ·{' '}
                {isBorrower
                  ? `From ${transaction.lenderName || 'the owner'}`
                  : `With ${transaction.borrowerName || 'the borrower'}`}
              </p>
            </div>
            <span className="ledger-stamp ledger-stamp--neutral tabular-data">
              #{transaction.id}
            </span>
          </div>

          <CustodyTrack
            transaction={transaction}
            refreshKey={evidenceRefresh}
            onResolved={() => txState.reload().catch(() => null)}
          />

          <section className="workspace-transaction-summary" aria-label="Agreement summary">
            <div>
              <span>Purpose</span>
              <strong>{transaction.agreedPurpose || transaction.purpose || '—'}</strong>
            </div>
            <div>
              <span>Duration</span>
              <strong className="tabular-data">
                {transaction.agreedDurationDays || transaction.requestedDurationDays || '—'} days
              </strong>
            </div>
            {transaction.dueAt && (
              <div>
                <span>Due</span>
                <strong>{new Date(transaction.dueAt).toLocaleDateString()}</strong>
              </div>
            )}
          </section>

          {actionError && (
            <p className="field-error" role="alert">
              {actionError}
            </p>
          )}

          {uploadSlots.length > 0 && (
            <section className="workspace-evidence-upload" aria-label="Evidence upload">
              <p className="workspace-section-title">Evidence</p>
              <div className="workspace-action-row">
                {uploadSlots.map((type) => (
                  <React.Fragment key={type}>
                    <Button
                      variant="outline"
                      size="sm"
                      loading={busy === `upload:${type}`}
                      onClick={() => uploadRefs[type].current?.click()}
                    >
                      <i className="bi bi-camera" aria-hidden="true" />
                      {UPLOAD_LABELS[type]}
                    </Button>
                    <input
                      ref={uploadRefs[type]}
                      type="file"
                      accept="image/png,image/jpeg"
                      hidden
                      onChange={(event) => {
                        handleUpload(type, event.target.files?.[0])
                        event.target.value = ''
                      }}
                    />
                  </React.Fragment>
                ))}
              </div>
            </section>
          )}

          {counterOpen && (
            <form className="workspace-inline-form" onSubmit={handleCounterSubmit} noValidate>
              <p className="workspace-section-title">Counter-offer</p>
              <label htmlFor="workspace-counter-duration">
                <span>Duration (days)</span>
                <input
                  id="workspace-counter-duration"
                  type="number"
                  min={1}
                  max={30}
                  value={counterDuration}
                  onChange={(event) => setCounterDuration(event.target.value)}
                />
              </label>
              <label htmlFor="workspace-counter-note">
                <span>Note (optional)</span>
                <input
                  id="workspace-counter-note"
                  type="text"
                  maxLength={255}
                  value={counterNote}
                  onChange={(event) => setCounterNote(event.target.value)}
                />
              </label>
              <Button type="submit" variant="primary" size="sm" loading={busy === 'counter'}>
                Send counter-offer
              </Button>
            </form>
          )}

          {extensionOpen && (
            <form className="workspace-inline-form" onSubmit={handleExtensionSubmit} noValidate>
              <p className="workspace-section-title">Request extension</p>
              <label htmlFor="workspace-extension-date">
                <span>Proposed return date</span>
                <input
                  id="workspace-extension-date"
                  type="date"
                  value={extensionDate}
                  onChange={(event) => setExtensionDate(event.target.value)}
                />
              </label>
              <label htmlFor="workspace-extension-note">
                <span>Note (optional)</span>
                <input
                  id="workspace-extension-note"
                  type="text"
                  maxLength={255}
                  value={extensionNote}
                  onChange={(event) => setExtensionNote(event.target.value)}
                />
              </label>
              <Button type="submit" variant="primary" size="sm" loading={busy === 'extensionRequest'}>
                Send request
              </Button>
            </form>
          )}

          {secondaryActions.length > 0 && (
            <section className="workspace-secondary-actions" aria-label="Other actions">
              <p className="workspace-section-title">Other actions</p>
              <div className="workspace-action-row">
                {secondaryActions.map((action) => (
                  <Button
                    key={action.key}
                    variant={action.variant || 'outline'}
                    size="sm"
                    loading={busy === action.key}
                    onClick={action.run}
                  >
                    <i className={`bi ${action.icon}`} aria-hidden="true" />
                    {action.label}
                  </Button>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </Drawer>
  )
}
