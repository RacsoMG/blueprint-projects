---
name: behavioral-patterns
description: Apply the behavioural design patterns Observer and Strategy. Use when a change must notify many listeners without coupling to them (UI event listeners, push notifications, domain events like "order paid", Spring ApplicationEvent), or when an algorithm must be swapped at runtime for the same input (payment method card/PayPal/Bizum, pricing, discounts, shipping cost, sorting). Also use to refactor long if/else or switch chains that select behaviour.
---

# Behavioural patterns — how objects talk and decide

| Pattern | One-liner (slide) | Reach for it when… |
|---|---|---|
| Observer | "Cuando algo cambia, avisa a todos los que escuchan." | One change, many reactions |
| Strategy | "Cambia el algoritmo en tiempo de ejecución." | Same input, interchangeable algorithms |

For an exact definition or the code-smell signals, call the MCP tool `get_pattern` (server `blueprint`).

---

## 1. Observer

**Idea:** `Sujeto` changes (42) → `notify()` → Obs 1, Obs 2, Obs 3 all update.
**Real world:** UI event **listeners** and **push notifications**.

Signals:
- A service method ends with "…and also send email, update stats, invalidate cache".
- Adding a new reaction means editing the originating service.

```java
// Spring's built-in observer: events
public record PedidoPagado(Long pedidoId, Long clienteId) {}

@Service @RequiredArgsConstructor
class PagoService {
    private final ApplicationEventPublisher eventos;
    void confirmar(Long pedidoId, Long clienteId) {
        // ... persist payment
        eventos.publishEvent(new PedidoPagado(pedidoId, clienteId)); // notify()
    }
}

@Component class EmailListener {
    @TransactionalEventListener void on(PedidoPagado e) { /* send email */ }
}
@Component class StockListener {
    @EventListener void on(PedidoPagado e) { /* release reservation */ }
}
```
Caveats: listener order isn't guaranteed. Use `@TransactionalEventListener` so nothing fires for a rolled-back change. Across services, use a broker (Kafka/RabbitMQ) instead.

## 2. Strategy

**Idea:** input `5` → `Contexto` with the selected strategy `×2` (alternatives `+10`, `x²`) → result. *Misma entrada, distinto algoritmo.*
**Real world:** choosing the **payment method: tarjeta, PayPal or Bizum**.

Signals:
- `switch (metodoPago)` with a different algorithm per branch.
- The same switch repeated in several classes.

```java
public interface MetodoPago {
    String id();                       // "tarjeta", "paypal", "bizum"
    Recibo cobrar(BigDecimal importe, String idempotencyKey);
}

@Component class PagoTarjeta implements MetodoPago { public String id() { return "tarjeta"; } /* ... */ }
@Component class PagoPaypal  implements MetodoPago { public String id() { return "paypal"; }  /* ... */ }
@Component class PagoBizum   implements MetodoPago { public String id() { return "bizum"; }   /* ... */ }

@Service
class CheckoutService {                // the Contexto
    private final Map<String, MetodoPago> metodos;
    CheckoutService(List<MetodoPago> todos) {
        this.metodos = todos.stream().collect(toMap(MetodoPago::id, m -> m));
    }
    Recibo pagar(String metodo, BigDecimal importe, String key) {
        return Optional.ofNullable(metodos.get(metodo))
            .orElseThrow(() -> new IllegalArgumentException("Método no soportado: " + metodo))
            .cobrar(importe, key);
    }
}
```

Strategy vs Factory Method: Factory decides **which object to create**, Strategy decides **which behaviour to run**. They often combine: a factory picks the strategy.

---

## How to apply this skill

1. Many reactions to one event → **Observer** (in-process: Spring events; cross-service: message broker).
2. Branching between interchangeable algorithms → **Strategy** (interface + one bean per variant + registry map).
3. Don't introduce Strategy for two branches that will never grow. A plain `if` is fine.
