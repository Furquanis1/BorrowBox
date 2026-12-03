import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { useParams } from 'react-router-dom'
import { useCommunity } from '../../contexts/CommunityContext'
import { useApp } from '../../contexts/AppContext'
import { useAsync } from '../../hooks/useAsync'
import { useWorkspaceDrawer } from '../../hooks/useWorkspaceDrawer'
import { listingService, assetService } from '../../services'
import EmptyState from '../../components/ui/EmptyState'
import Spinner from '../../components/ui/Spinner'
import Button from '../../components/ui/Button'
import ListingRowList from '../../components/dashboard/ListingRowList'
import CommunityBrowseControls from '../../components/common/CommunityBrowseControls'
import Pagination from '../../components/Pagination'
import {
  CATEGORY_FILTERS,
  matchesCategory,
  matchesSearchQuery,
} from '../../components/common/CategoryArtwork'

const PAGE_SIZE = 9

export default function ExplorePage() {
  const { communityId } = useParams()
  const { communities } = useCommunity()
  const { refreshTrigger } = useApp()
  const { openItem } = useWorkspaceDrawer()
  const community = communities.find((c) => String(c.id) === String(communityId)) || null
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('All')
  const [page, setPage] = useState(0)

  const fetchListings = useCallback(() => {
    if (!community) return Promise.resolve([])
    return listingService.getCommunityListings(community.id)
  }, [community?.id])

  const fetchMyAssetIds = useCallback(async () => {
    try {
      const assets = await assetService.listAssets()
      return assets.map((asset) => Number(asset.id))
    } catch {
      // Ownership only tailors the catalog action. If it cannot be resolved,
      // fall back to treating listings as requestable instead of hiding every
      // borrow/waitlist control on the page.
      return []
    }
  }, [])

  const { data: listings, loading, error, reload, retry } = useAsync(fetchListings, [community?.id])
  const { data: myAssetIds } = useAsync(fetchMyAssetIds, [])

  // The catalog drawer submits through the shared workspace overlay, so a
  // successful borrow/waitlist action signals refresh through AppContext.
  useEffect(() => {
    if (refreshTrigger > 0) reload().catch(() => null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshTrigger])

  const visibleListings = useMemo(
    () =>
      (listings || []).filter(
        (listing) => matchesSearchQuery(listing, query) && matchesCategory(listing, category)
      ),
    [listings, query, category]
  )

  const totalPages = Math.max(1, Math.ceil(visibleListings.length / PAGE_SIZE))
  const safePage = Math.min(page, totalPages - 1)
  const pagedListings = visibleListings.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE)

  if (!community) return null

  const openListing = (listing) => openItem(listing.assetId ?? listing.id)

  return (
    <div className="explore-dashboard">
      {loading ? (
        <Spinner />
      ) : error ? (
        <EmptyState
          className="ledger-empty-state"
          stamp="Ledger unavailable"
          icon="bi-exclamation-triangle"
          title="Could not load listings"
          description={error.message}
          action={
            <Button variant="outline" onClick={retry}>
              <i className="bi bi-arrow-clockwise" aria-hidden="true" />
              Try again
            </Button>
          }
        />
      ) : (
        <section aria-label="Explore listing">
          <CommunityBrowseControls
            query={query}
            onQueryChange={(value) => {
              setQuery(value)
              setPage(0)
            }}
            category={category}
            onCategoryChange={(value) => {
              setCategory(value)
              setPage(0)
            }}
            categories={CATEGORY_FILTERS}
          />

          {listings.length === 0 ? (
            <EmptyState
              className="ledger-empty-state"
              stamp="Catalog quiet"
              icon="bi-boxes"
              title="No items listed yet"
              description="Items offered in this community will show up here."
            />
          ) : visibleListings.length === 0 ? (
            <EmptyState
              className="ledger-empty-state"
              stamp="No ledger matches"
              icon="bi-search"
              title="No matching items"
              description="Try a different search or category."
              action={
                <Button
                  variant="link"
                  onClick={() => {
                    setQuery('')
                    setCategory('All')
                    setPage(0)
                  }}
                >
                  Clear filters
                </Button>
              }
            />
          ) : (
            <ListingRowList
              listings={pagedListings}
              myAssetIds={myAssetIds}
              onRequest={openListing}
              onJoinWaitlist={openListing}
            />
          )}

          {visibleListings.length > PAGE_SIZE && (
            <Pagination
              currentPage={safePage}
              totalPages={totalPages}
              onPageChange={setPage}
              totalElements={visibleListings.length}
              pageSize={PAGE_SIZE}
            />
          )}
        </section>
      )}
    </div>
  )
}
