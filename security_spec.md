# Security Specification — CR7 STAR SPORTS

## 1. Data Invariants
1. **Product Cost Isolation**: `product_private/{productId}` containing `costPrice` is strictly readable and writable by verified admins (`isAdmin()`). Customers and public visitors can never read cost margins.
2. **PII Isolation on Order Tracking**: `orders/{orderId}` contains customer PII (`customerName`, `phone`, `email`, `address`) and is readable only by the owning user (`userId == request.auth.uid`) or verified admins. Public tracking on `#track` reads strictly from `order_tracking/{orderId}`, which contains zero PII and disallows `list` queries so tracking IDs cannot be scraped.
3. **Admin Privilege Integrity**: `isAdmin()` verifies `request.auth.token.email_verified == true` and checks either the bootstrapped owner emails (`sohel901170@gmail.com`, `sohel901190@gmail.com`), `/admins/$(request.auth.uid)`, or `/admin_emails/$(request.auth.token.email.lower())`. Regular users cannot create or elevate records in `/admins` or `/admin_emails`.
4. **Order State & Ownership**: New customer/guest orders must start at `status == 'pending'` with empty `consignmentId`/`trackingCode` and `paymentVerified == false`. Authenticated owners may only transition their own `pending` order to `cancelled`, updating only `status` and `updatedAt`.
5. **Review Moderation Gate**: User-submitted reviews must have `userId == request.auth.uid`, `approved == false`, and `rating` between 1 and 5. Unauthenticated/non-admin list queries on `/reviews` must evaluate `resource.data.approved == true`.
6. **Coupon Anti-Scraping**: `/coupons/{couponId}` permits `get` by exact code ID for checkout validation, while `list` and writes are restricted to `isAdmin()`.
7. **Server-Validated Timestamps & Bounded Arrays**: All writes enforce `request.time` on `createdAt`/`updatedAt` where applicable, strict `hasAll`/`hasOnly` key allowlists, ID regex `^[a-zA-Z0-9_\-]+$`, and bounded arrays (`<= 20` or `<= 50`).

## 2. Dirty Dozen Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Unauthenticated read of `/product_private/prod_1`**: Denied by `isAdmin()`.
2. **Customer reading another user's `/orders/ORD-1002`**: Denied by `resource.data.userId == request.auth.uid || isAdmin()`.
3. **Unauthenticated `list` on `/order_tracking`**: Denied by `allow list: if isAdmin()`.
4. **Unauthenticated `list` on `/coupons`**: Denied by `allow list: if isAdmin()`.
5. **User self-promoting in `/admins/{uid}`**: Denied by `allow create, update, delete: if isAdmin()`.
6. **Customer creating an order with `status: 'confirmed'` or `paymentVerified: true`**: Denied by `isValidOrderCreate`.
7. **Customer updating own order's `total` or `status: 'delivered'`**: Denied by `affectedKeys().hasOnly(['status', 'updatedAt'])` and `incoming().status == 'cancelled'`.
8. **Customer cancelling an already `'shipped'` order**: Denied by `existing().status == 'pending'`.
9. **User submitting review with `approved: true`**: Denied by `incoming().approved == false`.
10. **Shadow field injection (`isAdmin: true`) on `/users/{uid}`**: Denied by `keys().hasOnly(...)`.
11. **Oversized document ID (`> 128` chars or invalid chars) on `/products/{id}`**: Denied by `isValidId()`.
12. **Client-spoofed `email_verified: false` attempting admin write**: Denied by `request.auth.token.email_verified == true`.
