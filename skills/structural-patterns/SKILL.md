---
name: structural-patterns
description: Apply the structural design patterns Adapter, Decorator and Facade. Use when two incompatible interfaces must work together (external API returns XML but the app expects JSON, wrapping a third-party SDK), when behaviour must be added to an object without modifying it (logging, caching, retries, pricing add-ons, BufferedReader around FileReader), or when clients should hit one simple entry point to a complex subsystem (a single `pedido()` coordinating stock, payment and shipping).
---

# Structural patterns — how objects fit together

| Pattern | One-liner (slide) | Reach for it when… |
|---|---|---|
| Adapter | "Hace que dos interfaces incompatibles trabajen juntas." | You have Formato A, you need Formato B |
| Decorator | "Envuelve un objeto para añadirle comportamiento sin tocarlo." | Stack optional extras on an object |
| Facade | "Una puerta simple a un sistema complejo." | Callers juggle many subsystems for one task |

For an exact definition or the code-smell signals, call the MCP tool `get_pattern` (server `blueprint`).

---

## 1. Adapter

**Idea:** *Lo que tienes* (Formato A, square) → Adapter → *Lo que necesitas* (Formato B, circle).
**Real world:** an external API returns **XML** and your app **expects JSON** / your domain object.

Signals:
- Third-party types (SDK classes, XML DTOs) leaking into services or controllers.
- Conversion code copy-pasted at every call site.

```java
// What the app wants
public interface ProveedorEnvios { Seguimiento seguimiento(String codigo); }

// What we have: a legacy XML client
@Component
class CorreosXmlAdapter implements ProveedorEnvios {
    private final CorreosXmlClient cliente;
    private final XmlMapper xml = new XmlMapper();
    CorreosXmlAdapter(CorreosXmlClient cliente) { this.cliente = cliente; }

    @Override public Seguimiento seguimiento(String codigo) {
        String raw = cliente.consultar(codigo);             // XML
        CorreosDto dto = xml.readValue(raw, CorreosDto.class);
        return new Seguimiento(dto.getEstado(), dto.getFecha()); // domain model
    }
}
```
Keeps the domain clean (hexagonal "port + adapter").

## 2. Decorator

**Idea:** `Café` 2,00 € wrapped in `+ Leche` 0,50 € → `coste()` = 2,25 €. The café class is never edited.
**Real world:** **`BufferedReader` wrapping `FileReader`** in Java.

Signals:
- Subclass explosion (`CafeConLeche`, `CafeConLecheYAzucar`…).
- Cross-cutting extras (cache, metrics, retry) mixed into business logic.

```java
public interface Bebida { BigDecimal coste(); }
public class Cafe implements Bebida { public BigDecimal coste() { return new BigDecimal("2.00"); } }

public abstract class ExtraDecorator implements Bebida {
    protected final Bebida base;
    protected ExtraDecorator(Bebida base) { this.base = base; }
}
public class ConLeche extends ExtraDecorator {
    public ConLeche(Bebida base) { super(base); }
    public BigDecimal coste() { return base.coste().add(new BigDecimal("0.50")); }
}

Bebida b = new ConLeche(new Cafe()); // 2.50
```
Spring note: AOP / `@Cacheable` / `@Transactional` are decorators applied via proxies. Prefer them for cross-cutting concerns.

## 3. Facade

**Idea:** `Cliente` → `pedido()` → `Facade` → Stock, Pago, Envío (*sistema complejo*).
**Real world:** a single **`pedido()`** that handles stock, payment and shipping.

Signals:
- Controller calls 3+ services in sequence to complete one use case.
- Same orchestration duplicated across endpoints/jobs.

```java
@Service
@RequiredArgsConstructor
public class PedidoFacade {
    private final StockService stock;
    private final PagoService pago;
    private final EnvioService envio;

    @Transactional
    public Confirmacion pedido(SolicitudPedido s) {
        stock.reservar(s.lineas());
        Recibo r = pago.cobrar(s.clienteId(), s.total(), s.idempotencyKey());
        Tracking t = envio.programar(s.direccion(), s.lineas());
        return new Confirmacion(r.id(), t.codigo());
    }
}
```
The facade orchestrates. It shouldn't swallow the subsystems' logic, and the subsystems stay usable on their own.

---

## How to apply this skill

1. Interface mismatch → **Adapter**. Add behaviour without editing → **Decorator**. Too many moving parts for the caller → **Facade**.
2. Adapter changes *the interface*, Decorator keeps *the same interface*, Facade *adds a new simpler interface*. Use this to break ties.
3. Keep adapters at the edges (infrastructure layer). Facades map well to application services / use cases.
