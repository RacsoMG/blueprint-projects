---
name: creational-patterns
description: Apply the creational design patterns Singleton, Factory Method and Builder. Use when code needs one shared instance (DB connection, logger, config), must pick which class to instantiate at runtime instead of calling `new` directly (email/SMS/push notifications, shape or parser by type), or builds complex objects with many optional fields (HTTP requests, DTOs, Lombok @Builder). Also use to refactor telescoping constructors, scattered `new`, or `switch(type) { new X() }` blocks.
---

# Creational patterns — how objects get created

Three patterns, one question: **who creates the object, and how?**

| Pattern | One-liner (slide) | Reach for it when… |
|---|---|---|
| Singleton | "Una sola instancia, compartida por todo el programa." | Exactly one instance must exist and be shared |
| Factory Method | "Decide qué clase crear para que tú no tengas que hacer `new`." | The concrete class depends on input/config |
| Builder | "Construye un objeto complejo paso a paso." | Many optional params, step-wise assembly |

For an exact definition or the code-smell signals, call the MCP tool `get_pattern` (server `blueprint`).

---

## 1. Singleton

**Idea:** Cliente 1, 2, 3 all call `getInstance()` → same `Instancia única`; *instancias creadas: 1*.
**Real world:** database connection or the app **logger**.

Signals:
- Expensive shared resource created in several places.
- Global config read repeatedly from disk.

Avoid / caveats:
- Hidden global state hurts testing. In Spring, **don't hand-roll** it: beans are singletons by default (`@Component`, `@Service`, `@Bean`). Inject them.
- Hand-rolled only outside a DI container; must be thread-safe.

```java
// Plain Java, thread-safe, lazy (holder idiom)
public final class AppLogger {
    private AppLogger() {}
    private static class Holder { static final AppLogger INSTANCE = new AppLogger(); }
    public static AppLogger getInstance() { return Holder.INSTANCE; }
}

// Spring: already a singleton — just inject it
@Component
public class AuditLogger { /* ... */ }
```

## 2. Factory Method

**Idea:** `crear("cuadrado")` → Factory → returns Cuadrado (not Círculo/Triángulo). Caller never writes `new`.
**Real world:** create **email, SMS or push** notifications depending on the user.

Signals:
- `switch`/`if-else` on a type string that ends in `new Something()`, repeated in several places.
- New variants require editing every caller.

Avoid: only one implementation and no realistic second one → YAGNI.

```java
public interface Notificador { void enviar(String destino, String mensaje); }

@Component("email") class EmailNotificador implements Notificador { /* ... */ }
@Component("sms")   class SmsNotificador   implements Notificador { /* ... */ }
@Component("push")  class PushNotificador  implements Notificador { /* ... */ }

@Component
public class NotificadorFactory {
    private final Map<String, Notificador> porCanal; // Spring injects bean-name -> bean
    public NotificadorFactory(Map<String, Notificador> porCanal) { this.porCanal = porCanal; }

    public Notificador crear(String canal) {
        Notificador n = porCanal.get(canal);
        if (n == null) throw new IllegalArgumentException("Canal no soportado: " + canal);
        return n;
    }
}
```
Adding WhatsApp = one new `@Component("whatsapp")` class, zero caller changes.

## 3. Builder

**Idea:** `new Casa()` → `.paredes()` → `.tejado()` → `.puerta()` → `.build()` → finished house.
**Real world:** assembling an **HTTP request** or any object with Lombok **`@Builder`**.

Signals:
- Constructor with 4+ params, several optional/nullable (telescoping constructors).
- Object must be valid/immutable once built.

```java
@Builder
@Value // immutable
public class Pedido {
    Long clienteId;
    List<LineaPedido> lineas;
    @Builder.Default String moneda = "EUR";
    String cupon; // optional
}

Pedido p = Pedido.builder().clienteId(7L).lineas(lineas).cupon("BLACK10").build();
```
Validate invariants in `build()` (custom builder) or a compact constructor, not in callers.

---

## How to apply this skill

1. Identify the creation problem: *one shared thing* → Singleton (or Spring bean); *which class* → Factory Method; *how to assemble* → Builder.
2. Check the "avoid" notes. A pattern with no real variation is overhead.
3. Prefer framework-native forms (Spring beans, `Map<String, Bean>` injection, Lombok `@Builder`) over hand-written boilerplate.
4. When refactoring, show the before/after and name the pattern in the commit message.
