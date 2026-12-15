# Spring Boot implementation of the 8 REST rules

Snippets target Spring Boot 3 / Java 17+. Adapt package names.

## 1 + 5 + 7 — Naming, nesting, versioning in one controller

```java
@RestController
@RequestMapping("/api/v1/carritos/{carritoId}/productos")   // v1, plural, lowercase, 2 levels max
public class CarritoProductosController {

    @GetMapping                       // list → GET collection
    public Page<ProductoDto> listar(@PathVariable Long carritoId, PageQuery q) { ... }

    @GetMapping("/{productoId}")      // read → GET item
    public ProductoDto leer(@PathVariable Long carritoId, @PathVariable Long productoId) { ... }

    @PostMapping                      // create → 201 + Location
    public ResponseEntity<ProductoDto> crear(@PathVariable Long carritoId,
                                             @Valid @RequestBody NuevoProducto body,
                                             UriComponentsBuilder uri) {
        ProductoDto p = service.add(carritoId, body);
        return ResponseEntity.created(uri.path("/api/v1/carritos/{c}/productos/{p}")
                .buildAndExpand(carritoId, p.id()).toUri()).body(p);
    }

    @DeleteMapping("/{productoId}")   // delete → 204
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void borrar(@PathVariable Long carritoId, @PathVariable Long productoId) { ... }
}
```
v2: a new controller under `/api/v2/...` with its own DTOs. v1 keeps working. On v1 responses add
`Deprecation: true` and `Sunset: <date>` once v2 ships.

## 2 — Idempotency-Key

```java
@PostMapping("/api/v1/pedidos")
public ResponseEntity<PedidoDto> crear(@RequestHeader("Idempotency-Key") String key,
                                       @Valid @RequestBody NuevoPedido body) {
    return idempotencia.ejecutar(key, body, () -> pedidoFacade.pedido(body));
}

@Service @RequiredArgsConstructor
class IdempotenciaService {
    private final IdempotencyRepo repo;   // table: key PK, request_hash, status, response_json, created_at

    @Transactional
    public <T> ResponseEntity<T> ejecutar(String key, Object req, Supplier<T> accion) {
        String hash = sha256(json(req));
        Optional<IdempotencyRecord> prev = repo.findById(key);
        if (prev.isPresent()) {
            if (!prev.get().hash().equals(hash))
                throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "Key reused with different body");
            return ResponseEntity.status(prev.get().status()).body(read(prev.get().response())); // replay
        }
        T result = accion.get();                       // charge once
        repo.save(new IdempotencyRecord(key, hash, 201, json(result)));
        return ResponseEntity.status(201).body(result);
    }
}
```
Concurrency: the unique PK on `key` makes a parallel duplicate fail on insert. Map that error to `409 Conflict`. Expire keys after roughly 24h.

## 3 — Cursor pagination

```java
public record PageQuery(@Max(100) Integer limit, String cursor) {
    int size() { return limit == null ? 20 : limit; }
}
public record CursorPage<T>(List<T> items, String nextCursor) {}

// Repository: keyset query, stable under inserts
@Query("select p from Producto p where (:after is null or p.id > :after) order by p.id asc")
List<Producto> after(@Param("after") Long after, Pageable limit);

CursorPage<ProductoDto> listar(PageQuery q) {
    Long after = q.cursor() == null ? null : decode(q.cursor());          // opaque base64 cursor
    List<Producto> rows = repo.after(after, PageRequest.of(0, q.size() + 1));
    boolean more = rows.size() > q.size();
    List<Producto> page = more ? rows.subList(0, q.size()) : rows;
    return new CursorPage<>(map(page), more ? encode(page.get(page.size() - 1).getId()) : null);
}
```

## 4 — Filter and sort (`?talla=M&sort=-fecha`)

```java
private static final Set<String> SORTABLE = Set.of("fecha", "precio", "nombre");

Sort parseSort(String sort) {                       // "-fecha,precio"
    if (sort == null || sort.isBlank()) return Sort.by("id");
    List<Sort.Order> orders = new ArrayList<>();
    for (String f : sort.split(",")) {
        boolean desc = f.startsWith("-");
        String field = desc ? f.substring(1) : f;
        if (!SORTABLE.contains(field)) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "sort: " + field);
        orders.add(desc ? Sort.Order.desc(field) : Sort.Order.asc(field));
    }
    return Sort.by(orders);
}
// Filters: Spring Data Specifications / QueryDSL built from an allow-listed set of params.
```

## 6 — Rate limiting (Bucket4j, 100 req/min)

```java
@Component
public class RateLimitFilter extends OncePerRequestFilter {
    private final Map<String, Bucket> buckets = new ConcurrentHashMap<>(); // use Redis/Caffeine-backed store in prod

    private Bucket bucket(String k) {
        return buckets.computeIfAbsent(k, x -> Bucket.builder()
            .addLimit(Bandwidth.builder().capacity(100).refillGreedy(100, Duration.ofMinutes(1)).build())
            .build());
    }

    @Override protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain chain)
            throws IOException, ServletException {
        String key = Optional.ofNullable(req.getUserPrincipal()).map(Principal::getName).orElse(req.getRemoteAddr());
        ConsumptionProbe p = bucket(key).tryConsumeAndReturnRemaining(1);
        if (p.isConsumed()) {
            res.setHeader("X-RateLimit-Remaining", String.valueOf(p.getRemainingTokens()));
            chain.doFilter(req, res);
        } else {
            res.setStatus(429);
            res.setHeader("Retry-After", String.valueOf(Math.max(1, p.getNanosToWaitForRefill() / 1_000_000_000)));
        }
    }
}
```
Auth endpoints (`/auth/login`, password reset) get a separate, much stricter bucket keyed by IP + username.

## 8 — Security: HTTPS + bearer token checked on every request

```java
@Bean
SecurityFilterChain api(HttpSecurity http) throws Exception {
    return http
        .requiresChannel(c -> c.anyRequest().requiresSecure())          // HTTPS only (or enforce at the gateway/LB)
        .csrf(AbstractHttpConfigurer::disable)                          // stateless token API
        .sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
        .authorizeHttpRequests(a -> a
            .requestMatchers("/api/v1/auth/**").permitAll()
            .anyRequest().authenticated())
        .oauth2ResourceServer(o -> o.jwt(Customizer.withDefaults()))   // validates JWT signature/exp on EVERY call
        .exceptionHandling(e -> e.authenticationEntryPoint(new HttpStatusEntryPoint(HttpStatus.UNAUTHORIZED))) // 401
        .build();
}
```
Also check ownership per resource (`@PreAuthorize("@carritos.esDueno(#carritoId, authentication)")`) and return 403 when it fails. Never accept `?token=` / `?access_token=` in URLs.
