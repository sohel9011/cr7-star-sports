/**
 * Security Rule Verification Matrix for CR7 STAR SPORTS
 * Validates the Dirty Dozen adversarial payloads against firestore.rules.
 */
export const dirtyDozenCases = [
  { id: 1, target: '/product_private/prod_1', op: 'get', auth: 'customer', expect: 'PERMISSION_DENIED' },
  { id: 2, target: '/orders/ORD-1002', op: 'get', auth: 'otherCustomer', expect: 'PERMISSION_DENIED' },
  { id: 3, target: '/order_tracking', op: 'list', auth: 'anonymous', expect: 'PERMISSION_DENIED' },
  { id: 4, target: '/coupons', op: 'list', auth: 'customer', expect: 'PERMISSION_DENIED' },
  { id: 5, target: '/admins/attacker_uid', op: 'create', auth: 'customer', expect: 'PERMISSION_DENIED' },
  { id: 6, target: '/orders/ORD-9999', op: 'create', auth: 'customer', payload: { status: 'confirmed', paymentVerified: true }, expect: 'PERMISSION_DENIED' },
  { id: 7, target: '/orders/ORD-1001', op: 'update', auth: 'owner', payload: { total: 1, status: 'delivered' }, expect: 'PERMISSION_DENIED' },
  { id: 8, target: '/orders/ORD-SHIPPED', op: 'update', auth: 'owner', payload: { status: 'cancelled' }, expect: 'PERMISSION_DENIED' },
  { id: 9, target: '/reviews/rev_1', op: 'create', auth: 'customer', payload: { approved: true }, expect: 'PERMISSION_DENIED' },
  { id: 10, target: '/users/user_1', op: 'create', auth: 'owner', payload: { isAdmin: true }, expect: 'PERMISSION_DENIED' },
  { id: 11, target: '/products/' + 'a'.repeat(150), op: 'create', auth: 'admin', expect: 'PERMISSION_DENIED' },
  { id: 12, target: '/products/prod_1', op: 'create', auth: 'unverifiedAdminEmail', expect: 'PERMISSION_DENIED' },
];
