import React from 'react'
import { Outlet } from 'react-router-dom'
import CommunityHeader from './CommunityHeader'
import CommunityMasthead from './CommunityMasthead'
import CommunityTabs from './CommunityTabs'
import WorkspaceOverlayDrawer from './WorkspaceOverlayDrawer'

export default function CommunityPageLayout() {
  return (
    <div className="community-page">
      <CommunityMasthead>
        <CommunityHeader />
      </CommunityMasthead>
      <CommunityTabs />
      <Outlet />
      <WorkspaceOverlayDrawer scope="community" />
    </div>
  )
}