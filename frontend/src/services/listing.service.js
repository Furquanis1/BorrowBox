import { apiClient } from '../utils/apiClient'

// Community listings are read by more than one surface at once (the masthead
// pulse strip and the Explore/Community pages). Share an in-flight request per
// community so a single failure is observed consistently by every consumer
// instead of one surface consuming the failure and another silently retrying.
// The entry is dropped as soon as the request settles, so an explicit retry
// always issues a fresh request.
const inFlightCommunityListings = new Map()

export const listingService = {
  getAssetListings: (assetId) => apiClient.get(`/assets/${assetId}/listings`),
  createListing: (assetId, data) => apiClient.post(`/assets/${assetId}/listings`, data),
  unlist: (assetId, communityId) => apiClient.del(`/assets/${assetId}/listings/${communityId}`),
  getCommunityListings: (communityId) => {
    const key = String(communityId)
    if (!inFlightCommunityListings.has(key)) {
      const request = apiClient
        .get(`/communities/${communityId}/listings`)
        .finally(() => inFlightCommunityListings.delete(key))
      inFlightCommunityListings.set(key, request)
    }
    return inFlightCommunityListings.get(key)
  },
}
