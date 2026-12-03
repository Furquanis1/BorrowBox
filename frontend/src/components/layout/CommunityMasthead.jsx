import React, { useCallback, useMemo } from 'react'
import { useCommunity } from '../../contexts/CommunityContext'
import { useAsync } from '../../hooks/useAsync'
import { useCommunityRoute } from '../../hooks/useCommunityRoute'
import { listingService } from '../../services'

function PulseChip({ label, value, loading }) {
  return (
    <div className="pulse-chip">
      <span className="pulse-chip-label">{label}</span>
      {loading ? (
        <>
          <span className="skeleton pulse-chip-skeleton" aria-hidden="true" />
          <span className="visually-hidden">Loading {label}</span>
        </>
      ) : (
        <span className="pulse-chip-value tabular-data">{value}</span>
      )}
    </div>
  )
}

/**
 * Ledger masthead for Community Space. It wraps the existing CommunityHeader
 * (so the page's h1/h2, badges, ARIA and Cypress hooks stay exactly where they
 * were) and adds trust/role stamps plus a tabular pulse strip.
 *
 * Every metric comes from data already used elsewhere in the frontend:
 *  - MEMBERS from CommunityContext (community.membershipCount)
 *  - CATALOG ITEMS / AVAILABLE UNITS from the existing community listings API
 *    that CommunityHomePage and DashboardPage already call.
 */
export default function CommunityMasthead({ children }) {
  const { community } = useCommunityRoute()
  const { membershipById, isManager, loading: communitiesLoading } = useCommunity()
  const communityId = community?.id

  const fetchListings = useCallback(() => {
    if (!communityId) return Promise.resolve([])
    return listingService.getCommunityListings(communityId).catch(() => [])
  }, [communityId])

  const { data: listings, loading: listingsLoading } = useAsync(fetchListings, [communityId])

  const catalog = useMemo(() => (Array.isArray(listings) ? listings : []), [listings])
  const catalogItems = catalog.length
  const availableUnits = useMemo(
    () => catalog.reduce((sum, listing) => sum + (Number(listing.availableUnits) || 0), 0),
    [catalog],
  )

  if (!community) return null

  const membership = membershipById[String(community.id)]
  const roleStamp = isManager(community.id)
    ? 'MANAGER'
    : membership?.status === 'ACTIVE'
      ? 'MEMBER'
      : membership?.status || 'VISITOR'
  const roleTone = membership?.status === 'ACTIVE' ? 'sage' : 'neutral'
  const membersLoading = communitiesLoading || !community

  return (
    <section className="community-masthead" aria-label="Community ledger masthead">
      <div className="community-masthead-main">
        <div className="community-masthead-brand">
          <span className="community-masthead-kicker">Community ledger</span>
          {children}
        </div>

        <div className="community-masthead-stamps">
          <span className="ledger-stamp ledger-stamp--sage">Trust circle</span>
          <span className={`ledger-stamp ledger-stamp--${roleTone}`}>{roleStamp}</span>
        </div>
      </div>

      <div className="community-pulse-strip" aria-label="Community pulse">
        <PulseChip
          label="MEMBERS"
          value={community.membershipCount || 0}
          loading={membersLoading}
        />
        <PulseChip
          label="CATALOG ITEMS"
          value={catalogItems}
          loading={listingsLoading}
        />
        <PulseChip
          label="AVAILABLE UNITS"
          value={availableUnits}
          loading={listingsLoading}
        />
      </div>
    </section>
  )
}
