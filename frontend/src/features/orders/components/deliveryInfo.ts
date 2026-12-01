import type { OrderDetail, DeliveryInfoSnapshot } from '@/shared/types';

type OrderLike = Pick<
  OrderDetail,
  | 'id'
  | 'orderCode'
  | 'fulfillmentType'
  | 'deliveryName'
  | 'deliveryPhone'
  | 'deliveryAddress'
  | 'note'
>;

export function deliveryInfoFromOrder(order: OrderLike): DeliveryInfoSnapshot {
  return {
    orderId: order.id,
    orderCode: order.orderCode,
    fulfillmentType: order.fulfillmentType,
    deliveryName: order.deliveryName,
    deliveryPhone: order.deliveryPhone,
    deliveryAddress: order.deliveryAddress,
    deliveryNote: order.note,
  };
}
