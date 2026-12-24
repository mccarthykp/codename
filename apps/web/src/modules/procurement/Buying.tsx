import { Button } from '../../design/controls'
import { materials } from '../../core'
import { Catalog } from './Catalog'
import { Quotes } from './Quotes'
import { OrderDetail, Orders } from './Orders'
import type { BuyingProps } from './shared'

export function Buying(props: BuyingProps) {
  const [, id] = props.path.split('/')
  if (!id) return props.page === 'catalog' ? <Catalog {...props}/> : <Orders {...props}/>
  if (props.page === 'catalog') {
    const material = materials.find(item => item.id === id)
    if (material) return <Quotes key={material.id + props.userId} {...props} material={material}/>
  } else {
    const order = props.state.orders.find(item => item.id === id)
    if (order) return <OrderDetail key={order.id + props.userId} {...props} order={order}/>
  }
  return <section className="buy-empty"><h1>{props.page === 'catalog' ? 'Material' : 'Order'} unavailable</h1>
    <Button variant="outline" onClick={() => props.navigate(props.page)}>Back to {props.page === 'catalog' ? 'material catalog' : 'purchase orders'}</Button></section>
}
