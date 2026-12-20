import {
  ORDER_STATUS_LABELS,
  type StaffOrderView,
} from "@delivery/shared";

function money(value: string | null): string {
  return value ?? "—";
}

export function StaffOrdersTable({ orders }: { orders: StaffOrderView[] }) {
  return (
    <div className="table-scroll">
      <table className="staff-table">
        <colgroup>
          <col />
          <col className="col-status" />
          <col className="col-metric" />
          <col className="col-metric" />
          <col className="col-metric" />
          <col className="col-metric" />
          <col className="col-status" />
        </colgroup>
        <thead>
          <tr>
            <th>رقم الطلب</th>
            <th>الحالة</th>
            <th>أجرة التوصيل</th>
            <th>الانتظار</th>
            <th>العمولة</th>
            <th>الإجمالي</th>
            <th>التاريخ</th>
          </tr>
        </thead>
        <tbody>
          {orders.length === 0 ? (
            <tr>
              <td colSpan={7}>لا طلبات مسندة</td>
            </tr>
          ) : (
            orders.map((order) => (
              <tr key={order.id}>
                <td>
                  <span className="num">{order.code}</span>
                </td>
                <td>{ORDER_STATUS_LABELS[order.status]}</td>
                <td>
                  <span className="num">{money(order.deliveryFee)}</span>
                </td>
                <td>
                  <span className="num">{money(order.waitFee)}</span>
                </td>
                <td>
                  <span className="num">{money(order.commissionAmount)}</span>
                </td>
                <td>
                  <span className="num">{money(order.customerTotal)}</span>
                </td>
                <td>
                  <span className="num">{order.createdAt.slice(0, 10)}</span>
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
