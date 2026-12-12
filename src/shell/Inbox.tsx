import { useState } from 'react'
import { Bell, Package } from 'lucide-react'
import { repository, type State } from '../core'

export function Inbox({state,userId,navigate}: {state:State,userId:string,navigate:(path:string)=>void}) {
  const [unreadOnly, setUnreadOnly] = useState(false)
  const [error, setError] = useState('')
  const mine = state.notifications.filter(n => n.userId === userId)
  const unread = mine.filter(n => !n.read)
  const records = (unreadOnly ? unread : mine).slice().sort((a,b)=>b.createdAt.localeCompare(a.createdAt))
  async function mark(ids: string[]) {
    try {
      for (const notificationId of ids) await repository.execute(userId,{type:'read',notificationId})
      setError('')
      return true
    } catch(e) { setError(e instanceof Error?e.message:'Could not update notification.'); return false }
  }
  return <div className="shell-page"><header><h1>Notifications</h1><p>Purchasing activity and updates for your demo user.</p></header>
    <div className="inbox-controls"><label className="shell-check">Unread only<input type="checkbox" checked={unreadOnly} onChange={e=>setUnreadOnly(e.target.checked)}/></label>
    {unread.length>0 && <button className="shell-button with-check" onClick={()=>void mark(unread.map(n=>n.id))}><span className="icon-label">Mark all as read</span><span className="checkmark" aria-hidden="true" /></button>}</div>
    {error && <p role="alert">{error}</p>}
    <div className="notice-list">{records.map(n=><article key={n.id}>
      <span className="notice-icon">{n.orderId?<Package size={20}/>:<Bell size={20}/>}</span>
      <div><strong>{n.message}</strong><small>{new Date(n.createdAt).toLocaleString([], {dateStyle:'medium',timeStyle:'short'})} · {n.read?'Read':'Unread'}</small></div>
      <div className="notice-actions">{n.orderId && <button className="shell-button" onClick={async()=>{if(n.read || await mark([n.id])) navigate('orders/'+n.orderId)}}>View request</button>}
      {!n.read && <button className="quiet-action" onClick={()=>void mark([n.id])}>Mark read</button>}</div>
    </article>)}</div>{!records.length && <div className="blank"><Bell/><h2>{unreadOnly?'All caught up':'No notifications yet'}</h2></div>}
  </div>
}
