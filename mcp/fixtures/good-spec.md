# Blueprint: Shopping cart API

## 1. Goal
Let a logged-in customer manage a cart and pay for it exactly once.

## 2. Scope
- In: cart CRUD, checkout with card/PayPal/Bizum.
- Out: shipping, invoices.

## 3. Functional requirements
- FR-1: A customer can add a product to their cart.
- FR-2: A customer can pay the cart with card, PayPal or Bizum.

## 4. Acceptance criteria
- AC-1 (FR-1): Given an empty cart, when the customer POSTs product 321, then the cart contains 1 line and the API returns 201.
- AC-2 (FR-2): Given a cart, when the same payment is sent twice with the same Idempotency-Key, then only one charge exists and both responses are identical.

## 5. API contract
```
GET    /api/v1/carritos/{carritoId}/productos?limit=20&cursor=abc
POST   /api/v1/carritos/{carritoId}/productos
DELETE /api/v1/carritos/{carritoId}/productos/{productoId}
POST   /api/v1/pagos
```

## 6. Data model
Carrito(id, clienteId), LineaCarrito(carritoId, productoId, cantidad), Pago(id, carritoId, metodo, idempotencyKey UNIQUE).

## 7. Non-functional requirements
- NFR-1: p95 latency under 300 ms at 50 req/s.

## 8. Constraints & stack
Java 21, Spring Boot 3, PostgreSQL.

## 9. Open questions
- None
