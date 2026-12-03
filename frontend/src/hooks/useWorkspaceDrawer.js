import { useCallback } from 'react'
import { useSearchParams } from 'react-router-dom'

/**
 * URL state for the connected workspace drawer.
 *
 * `?item=<assetId>` opens the catalog item/borrow flow and `?tx=<id>` opens the
 * unified transaction workspace. `?from=` is a lightweight breadcrumb marker
 * for in-drawer transitions (item → transaction and back) so a second drawer
 * never has to be stacked on top of the first. `?surface=overlay` opts /me deep
 * links into the unified drawer while bare `?tx=` keeps the legacy Conversation
 * Drawer fallback intact for direct links and Cypress.
 *
 * Opening a drawer pushes history, so browser Back removes the query while the
 * underlying page keeps its local filters and scroll position. Closing and
 * in-drawer back navigation replace the query so the single drawer history is
 * kept shallow.
 */
export function useWorkspaceDrawer() {
  const [searchParams, setSearchParams] = useSearchParams()

  const itemId = searchParams.get('item')
  const txId = searchParams.get('tx')
  const from = searchParams.get('from')
  const surface = searchParams.get('surface')

  const update = useCallback(
    (mutate, options) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev)
          mutate(next)
          return next
        },
        options
      )
    },
    [setSearchParams]
  )

  const applyTarget = useCallback(
    (next, target, fromValue, overlay) => {
      next.delete('item')
      next.delete('tx')
      next.set(target.key, String(target.value))
      if (fromValue != null && fromValue !== '') next.set('from', String(fromValue))
      else next.delete('from')
      if (overlay) next.set('surface', 'overlay')
      else next.delete('surface')
    },
    []
  )

  const openItem = useCallback(
    (assetId, { from: fromValue, overlay = true, replace = false } = {}) => {
      update((next) => applyTarget(next, { key: 'item', value: assetId }, fromValue, overlay), {
        replace,
      })
    },
    [update, applyTarget]
  )

  const openTx = useCallback(
    (transactionId, { from: fromValue, overlay = true, replace = false } = {}) => {
      update((next) => applyTarget(next, { key: 'tx', value: transactionId }, fromValue, overlay), {
        replace,
      })
    },
    [update, applyTarget]
  )

  const close = useCallback(() => {
    update(
      (next) => {
        next.delete('item')
        next.delete('tx')
        next.delete('from')
        next.delete('surface')
      },
      { replace: true }
    )
  }, [update])

  return { itemId, txId, from, surface, openItem, openTx, close }
}

export default useWorkspaceDrawer
