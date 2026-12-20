import { memo } from 'react'
import { BookOpen } from 'lucide-react'
import { Card, PageHeader } from '../design/patterns'

export const Guide = memo(function Guide() {
  return <div className="shell-page"><PageHeader title="Demo guide" description="Follow one aluminum plate purchase in Demo Workspace."/>
  <Card className="guide-panel"><BookOpen className="guide-icon"/><h2>A five-minute purchasing walkthrough</h2>
  <ol><li><strong>Source the material as Alex.</strong> Open Aluminum plate in Material sourcing. Compare four illustrative offers for 1,000 lb. Choose NOX Metals and submit the purchase request.</li>
  <li><strong>Review the request as Kyle.</strong> Select the account icon at the bottom of the sidebar, open Preferences → Account → Switch user, choose Kyle McCarthy, and open Purchase approvals. Review the cost and approve or decline. Under Finance, Overview shows the company’s working capital, customer invoices and lender obligations.</li>
  <li><strong>Follow the order as Alex.</strong> Open the decision in Notifications. On an approved request, issue the demo PO, simulate shipment, and record receipt. Each step appears in its history.</li>
  <li><strong>Test permissions as Kevin.</strong> Select the account icon and open Workspace settings → Users, select the permissions icon for Alex, and remove Alex’s ability to submit a purchase request. Switch back to Alex to check the effect, then restore the permission as Kevin.</li></ol>
  <p>For a two-screen demo, open this address in two tabs of the same browser and choose a different user in each. Tabs share demo records while each keeps its own user selection.</p>
  </Card><Card className="guide-panel"><h2>Demo data and boundaries</h2><p>Supplier names and office locations identify real businesses. Material images, offers, transactions, lenders, invoices, financial figures and tracking events are illustrative. Preferences represent this fictional workspace. All actions stay in this browser.</p>
  <p>The user switcher demonstrates interface permissions. Anyone with access to the browser can inspect or change local data. Use synthetic information only.</p></Card></div>
})
