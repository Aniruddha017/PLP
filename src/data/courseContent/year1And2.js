export const YEAR_1_AND_2_CONTENT = {
  "Pointers & Direct Memory Addressing": {
    overview:
      "A pointer is a variable that stores the memory address of another variable rather than a direct value. Understanding pointer arithmetic, dereferencing, and pass-by-reference is essential for low-level systems programming and dynamic structures in C/C++.",
    key_points: [
      "`&x` yields the memory address of `x`; `*p` dereferences pointer `p` to read or write the value at that address.",
      "Pointer arithmetic scales automatically by `sizeof(*p)` (e.g., `p + 1` advances by 4 bytes for `int*`).",
      "Always initialize pointers (or set to `nullptr`/`NULL`) and avoid returning addresses of local stack variables (dangling pointers)."
    ],
    exam_pitfalls: [
      "Confusing `int *p` (pointer to int) with `*p` (dereference) in declarations vs expressions.",
      "Dereferencing an uninitialized or freed pointer causes undefined behavior / segmentation fault."
    ],
    formulas: [
      {
        name: "Pointer Offset Address",
        expression: "$$\\text{addr}(p + k) = \\text{addr}(p) + k \\times \\text{sizeof}(*p)$$",
        note: "Compiler scales integer offsets by the size of the pointed-to type."
      }
    ],
    code_example: {
      language: "c",
      code: "int x = 42;\nint *ptr = &x;\n*ptr = 99; // x is now 99\nint arr[3] = {10, 20, 30};\nint second = *(arr + 1); // 20"
    },
    flashcards: [
      { front: "What does the `&` (address-of) operator return?", back: "The memory address where the operand is stored in RAM." },
      { front: "What is a dangling pointer?", back: "A pointer that still references a memory location that has been freed or gone out of scope." },
      { front: "Why does `p + 1` on an `int*` advance by 4 bytes (on 32-bit int)?", back: "Pointer arithmetic scales by `sizeof(*p)`." }
    ],
    quiz: [
      {
        question: "If `int *p` points to address `0x1000` and `sizeof(int) == 4`, what address is `p + 3`?",
        options: ["0x1003", "0x100C", "0x1012", "0x1004"],
        correct_index: 1,
        explanation: "3 * 4 = 12 bytes = 0xC in hex, so 0x1000 + 0xC = 0x100C."
      },
      {
        question: "Which hazard occurs when two pointers reference freed heap memory?",
        options: ["Stack overflow", "Dangling pointer / Use-after-free", "Integer overflow", "Linkage error"],
        correct_index: 1,
        explanation: "Accessing memory after `free()` or `delete` triggers use-after-free undefined behavior."
      }
    ]
  },
  "Recursion & Execution Call Stacks": {
    overview:
      "Recursion solves a problem by reducing it into smaller self-similar subproblems until reaching a base case. Each active call pushes a stack frame (parameters, locals, return address) onto the LIFO call stack.",
    key_points: [
      "Every valid recursion needs: (1) a base case that terminates without recursing, and (2) a recursive step that strictly shrinks toward the base case.",
      "Stack space complexity is proportional to maximum recursion depth $O(d)$.",
      "Tail recursion can be optimized into a loop by compilers (TCO) without growing the stack."
    ],
    exam_pitfalls: [
      "Missing or unreachable base case leads to infinite recursion and stack overflow.",
      "Naive recursive Fibonacci takes $O(2^n)$ time due to overlapping subproblems."
    ],
    formulas: [
      {
        name: "Linear Recursion Time & Space",
        expression: "$$T(n) = T(n-1) + O(1) \\implies T(n) = O(n),\\; S(n) = O(n)$$",
        note: "Each level pushes one frame until depth $n$."
      },
      {
        name: "Binary Divide-and-Conquer",
        expression: "$$T(n) = 2T(n/2) + O(n) \\implies T(n) = O(n \\log n),\\; S(n) = O(\\log n)$$",
        note: "Call stack depth equals tree height $\\log_2 n$."
      }
    ],
    code_example: {
      language: "c",
      code: "long factorial(int n) {\n    if (n <= 1) return 1;      // base case\n    return n * factorial(n - 1); // recursive step\n}"
    },
    flashcards: [
      { front: "What is stored inside each call stack frame?", back: "Function arguments, local variables, saved registers, and the return address." },
      { front: "What causes a stack overflow in recursion?", back: "Missing base case or recursion depth exceeding the thread's call stack limit." },
      { front: "Space complexity of a depth-$h$ binary tree traversal?", back: "$O(h)$ — at most $h$ frames active on the stack simultaneously." }
    ],
    quiz: [
      {
        question: "What is the space complexity of recursive binary search on a sorted array of size $n$?",
        options: ["O(1)", "O(log n)", "O(n)", "O(n log n)"],
        correct_index: 1,
        explanation: "Binary search halves the input each call, creating at most O(log n) stack frames."
      },
      {
        question: "Which data structure manages active function calls at runtime?",
        options: ["Queue (FIFO)", "Min-Heap", "Call Stack (LIFO)", "Hash Table"],
        correct_index: 2,
        explanation: "The most recently called function must finish and return first (LIFO)."
      }
    ]
  },
  "Bitwise Manipulation & Bitmasking": {
    overview:
      "Bitwise operators act directly on individual binary bits of integers, enabling constant-time flags, subset enumeration, parity checks, and low-level hardware control.",
    key_points: [
      "Common operations: check bit `(x >> k) & 1`, set bit `x | (1 << k)`, clear bit `x & ~(1 << k)`, toggle `x ^ (1 << k)`.",
      "Power-of-two test (for $x > 0$): `(x & (x - 1)) == 0` clears the lowest set bit.",
      "`x ^ x = 0` and `x ^ 0 = x` allow finding a unique non-paired element in $O(n)$ time and $O(1)$ space."
    ],
    exam_pitfalls: [
      "Bitwise `&` has lower precedence than `==` in C/C++, so always parenthesize: `(x & 1) == 0`.",
      "Shifting a signed negative integer or shifting by `>= bitwidth` is undefined behavior in C/C++."
    ],
    formulas: [
      {
        name: "Brian Kernighan's Lowest Set Bit",
        expression: "$$x \\leftarrow x \\;\\&\\; (x - 1)$$",
        note: "Clears the rightmost 1-bit in $O(1)$, enabling popcount in $O(\\text{set bits})$."
      }
    ],
    code_example: {
      language: "c",
      code: "bool isPowerOfTwo(unsigned int n) {\n    return n > 0 && (n & (n - 1)) == 0;\n}\nint countBits(unsigned int n) {\n    int c = 0;\n    while (n) { n &= (n - 1); c++; }\n    return c;\n}"
    },
    flashcards: [
      { front: "How do you clear the $k$-th bit of integer `x`?", back: "`x & ~(1 << k)`" },
      { front: "How does `x & (x - 1)` modify `x`?", back: "It turns off the rightmost (least significant) 1-bit." },
      { front: "What is `a ^ b ^ a`?", back: "`b`, because XOR is associative/commutative and `a ^ a = 0`." }
    ],
    quiz: [
      {
        question: "Which expression tests whether the 3rd bit (0-indexed) of `n` is set?",
        options: ["n & 3", "(n >> 3) & 1", "n | (1 << 3)", "n ^ 3"],
        correct_index: 1,
        explanation: "Right-shifting by 3 puts bit 3 at position 0, and `& 1` isolates it."
      }
    ]
  },
  "Dynamic Memory Allocation (malloc, free)": {
    overview:
      "Dynamic allocation reserves memory on the heap at runtime so data structures can outlive a single function call or resize based on input size.",
    key_points: [
      "`malloc(bytes)` returns an uninitialized `void*`; `calloc(n, size)` zero-initializes memory; `realloc` resizes an allocation.",
      "Every `malloc`/`calloc`/`realloc` must be paired with exactly one `free()` to prevent memory leaks.",
      "Always check if `malloc` returned `NULL` before dereferencing."
    ],
    exam_pitfalls: [
      "Forgetting `free()` causes memory leaks; calling `free()` twice causes double-free corruption.",
      "Never use `sizeof(ptr)` instead of `sizeof(*ptr)` when computing allocation byte sizes."
    ],
    formulas: [
      {
        name: "Heap Array Allocation",
        expression: "$$\\text{bytes} = n \\times \\text{sizeof}(\\text{element})$$",
        note: "Pass `n * sizeof(*arr)` to `malloc`."
      }
    ],
    code_example: {
      language: "c",
      code: "int *arr = malloc(n * sizeof(*arr));\nif (!arr) return -1;\n// use arr[0..n-1]\nfree(arr);\narr = NULL;"
    },
    flashcards: [
      { front: "Difference between `malloc` and `calloc`?", back: "`malloc` leaves bytes uninitialized; `calloc(n, size)` zeroes all bytes." },
      { front: "Why set `ptr = NULL` right after `free(ptr)`?", back: "Prevents accidental use-after-free or double-free bugs (`free(NULL)` is a safe no-op)." }
    ],
    quiz: [
      {
        question: "What happens when you call `free(NULL)` in standard C?",
        options: ["Segmentation fault", "Undefined behavior", "Safe no-op", "Frees stack frame"],
        correct_index: 2,
        explanation: "The C standard guarantees `free(NULL)` performs no action."
      }
    ]
  },
  "Structs, Unions & Memory Alignment": {
    overview:
      "Structs group heterogeneous fields sequentially in memory (with alignment padding), whereas unions overlay all fields at the same starting address so only one member is active at a time.",
    key_points: [
      "CPU reads aligned words faster; compilers insert padding bytes between struct members to satisfy alignment.",
      "Reordering struct fields from largest alignment to smallest minimizes padding waste.",
      "`sizeof(union)` equals the size of its largest member (rounded up to max alignment)."
    ],
    exam_pitfalls: [
      "Assuming `sizeof(struct)` equals the sum of member sizes—always account for trailing and internal padding."
    ],
    formulas: [
      {
        name: "Struct Alignment Bound",
        expression: "$$\\text{align}(\\text{struct}) = \\max_i \\text{align}(m_i)$$",
        note: "Total struct size is padded to a multiple of its strictest member alignment."
      }
    ],
    code_example: {
      language: "c",
      code: "struct Padded { char a; int b; char c; }; // typically 12 bytes\nstruct Tight  { int b; char a; char c; }; // typically 8 bytes\nunion Data    { int i; double d; };       // 8 bytes"
    },
    flashcards: [
      { front: "How does a `union` differ from a `struct` in memory?", back: "Struct members occupy distinct offsets; union members share the exact same memory address." },
      { front: "How can you reduce padding inside a C struct?", back: "Order fields from largest alignment requirement (e.g. `double`, pointers, `int`) down to smallest (`char`)." }
    ],
    quiz: [
      {
        question: "On a 64-bit platform (`int`=4B, `char`=1B), what is the typical `sizeof` of `struct { int a; char b; char c; }`?",
        options: ["6 bytes", "8 bytes", "12 bytes", "16 bytes"],
        correct_index: 1,
        explanation: "4 + 1 + 1 = 6 bytes, padded to 8 bytes (multiple of 4-byte `int` alignment)."
      }
    ]
  },
  "File I/O and Stream Operations": {
    overview:
      "File I/O abstracts persistent storage as byte or text streams (`FILE*` in C, `fstream` in C++), buffered in user space to minimize expensive OS kernel syscalls.",
    key_points: [
      "Open modes: `\"r\"` (read), `\"w\"` (truncate/create write), `\"a\"` (append), plus `b` for binary (`\"rb\"`, `\"wb\"`).",
      "Buffered streams flush on newline (stdout), buffer full, `fflush()`, or `fclose()`.",
      "Always check `fopen` for `NULL` and call `fclose` so buffered writes hit disk."
    ],
    exam_pitfalls: [
      "Using `while (!feof(fp))` reads the last item twice—check the return value of `fgets`/`fread`/`fscanf` instead."
    ],
    formulas: [],
    code_example: {
      language: "c",
      code: "FILE *fp = fopen(\"notes.txt\", \"r\");\nif (!fp) return 1;\nchar buf[256];\nwhile (fgets(buf, sizeof(buf), fp)) {\n    // process line\n}\nfclose(fp);"
    },
    flashcards: [
      { front: "Why is `while (!feof(fp))` an anti-pattern in C?", back: "`feof` only becomes true *after* a read attempt fails at EOF, causing an extra loop iteration." },
      { front: "Why use binary mode (`\"rb\"`/`\"wb\"`)?", back: "Prevents newline translation (`\\n` vs `\\r\\n`) and reads/writes raw bytes accurately." }
    ],
    quiz: [
      {
        question: "What does opening an existing file with `fopen(path, \"w\")` do?",
        options: ["Appends to end", "Truncates content to zero length", "Fails if file exists", "Opens read-only"],
        correct_index: 1,
        explanation: "`\"w\"` truncates an existing file to 0 bytes or creates a new file."
      }
    ]
  },
  "Balanced Binary Search Trees (AVL, Red-Black Trees)": {
    overview:
      "Self-balancing BSTs prevent worst-case $O(n)$ skewed trees by restoring logarithmic height after insertions and deletions via local tree rotations.",
    key_points: [
      "AVL trees keep $|\\text{height}(L) - \\text{height}(R)| \\le 1$ at every node using LL, RR, LR, and RL rotations.",
      "Red-Black trees relax height balance slightly ($h \\le 2\\log_2(n+1)$) so inserts/deletes need fewer rotations ($\\le 2$ / $\\le 3$), favored in `std::map` and Linux CFS.",
      "Search, insert, and delete all run in guaranteed $O(\\log n)$ worst-case time."
    ],
    exam_pitfalls: [
      "Confusing when a double rotation (LR or RL) is needed vs a single rotation (LL or RR)."
    ],
    formulas: [
      {
        name: "AVL Balance Factor",
        expression: "$$\\text{BF}(v) = h(\\text{left}(v)) - h(\\text{right}(v)) \\in \\{-1, 0, +1\\}$$",
        note: "Trigger rotations whenever $|\\text{BF}(v)| = 2$."
      },
      {
        name: "Worst-Case Tree Height",
        expression: "$$h_{\\text{AVL}} < 1.44 \\log_2(n + 2), \\quad h_{\\text{RB}} \\le 2\\log_2(n + 1)$$",
        note: "AVL has tighter lookup height; Red-Black has faster amortized updates."
      }
    ],
    code_example: {
      language: "python",
      code: "def rotate_right(y):\n    x = y.left\n    T2 = x.right\n    x.right = y\n    y.left = T2\n    update_height(y)\n    update_height(x)\n    return x"
    },
    flashcards: [
      { front: "When do you perform an LR (Left-Right) double rotation in an AVL tree?", back: "When a node has BF = +2 and its left child has BF = -1 (inserted into left child's right subtree)." },
      { front: "Why do `std::map` and Java `TreeMap` prefer Red-Black trees over AVL?", back: "Red-Black trees perform at most 2 rotations on insert and 3 on delete, making updates faster in practice." }
    ],
    quiz: [
      {
        question: "What is the worst-case time complexity of inserting into an AVL tree of $n$ nodes?",
        options: ["O(1)", "O(log n)", "O(n)", "O(n log n)"],
        correct_index: 1,
        explanation: "Height is strictly $O(\\log n)$, and rebalancing walks back up at most $O(\\log n)$ ancestors."
      },
      {
        question: "Which rotation fixes an imbalance caused by inserting into the right child of a right-heavy node (RR case)?",
        options: ["Single Left Rotation", "Single Right Rotation", "Left-Right Rotation", "Right-Left Rotation"],
        correct_index: 0,
        explanation: "A right-right imbalance is resolved with a single left rotation."
      }
    ]
  },
  "Hash Tables & Collision Resolution (Chaining, Probing)": {
    overview:
      "Hash tables map keys to array buckets using a hash function to achieve $O(1)$ expected lookup, insertion, and deletion, resolving collisions via Separate Chaining or Open Addressing.",
    key_points: [
      "Separate Chaining stores a linked list (or bucket tree) at each slot; handles load factors $\\alpha > 1$.",
      "Open Addressing (Linear Probing, Quadratic Probing, Double Hashing) keeps all entries inline in the array, requiring $\\alpha < 1$ and tombstone markers on delete.",
      "Resize (rehash to $2\\times$ capacity) when load factor exceeds threshold (e.g. $0.75$) to keep $O(1)$ amortized cost."
    ],
    exam_pitfalls: [
      "Forgetting tombstone markers when deleting in Open Addressing breaks search chains for later keys."
    ],
    formulas: [
      {
        name: "Load Factor",
        expression: "$$\\alpha = \\frac{n}{m}$$",
        note: "$n$ = stored keys, $m$ = table size. Expected search time is $O(1 + \\alpha)$ under uniform hashing."
      }
    ],
    code_example: {
      language: "python",
      code: "def probe_linear(table, key, m):\n    idx = hash(key) % m\n    while table[idx] is not None and table[idx] != key:\n        idx = (idx + 1) % m\n    return idx"
    },
    flashcards: [
      { front: "What is primary clustering?", back: "Long runs of occupied slots forming in Linear Probing, degrading probe lengths." },
      { front: "Why use Double Hashing over Linear Probing?", back: "Step size depends on a second hash $h_2(k)$, eliminating primary and secondary clustering." }
    ],
    quiz: [
      {
        question: "Why must deleted slots be marked with a special tombstone in Open Addressing?",
        options: ["To save RAM", "So searches don't stop early before reaching keys hashed later in the probe chain", "To sort keys", "To compute load factor"],
        correct_index: 1,
        explanation: "Marking a deleted slot as empty (`None`) would prematurely terminate probing for keys placed past it."
      }
    ]
  },
  "Priority Queues & Binary/Fibonacci Heaps": {
    overview:
      "Heaps implement priority queues in a compact array representation, supporting fast retrieval and removal of the minimum (or maximum) priority element.",
    key_points: [
      "In a 0-indexed binary heap: parent is `(i - 1) // 2`, children are `2*i + 1` and `2*i + 2`.",
      "Bottom-up `heapify` builds a heap from an array in $O(n)$ time (not $O(n \\log n)$!).",
      "Fibonacci heaps achieve $O(1)$ amortized `insert` and `decrease-key`, accelerating Dijkstra on dense graphs."
    ],
    exam_pitfalls: [
      "Assuming building a heap takes $O(n \\log n)$—Floyd's bottom-up heapify takes $O(n)$."
    ],
    formulas: [
      {
        name: "Binary Heap Complexities",
        expression: "$$\\text{peek}: O(1),\\; \\text{push/pop}: O(\\log n),\\; \\text{buildHeap}: O(n)$$",
        note: "0-indexed children at $2i+1$ and $2i+2$."
      }
    ],
    code_example: {
      language: "python",
      code: "import heapq\nh = [5, 1, 8, 3]\nheapq.heapify(h)        # O(n)\nsmallest = heapq.heappop(h) # 1 in O(log n)"
    },
    flashcards: [
      { front: "Time complexity of Floyd's bottom-up `heapify` on $n$ items?", back: "$O(n)$, because most nodes are near the bottom and sift down very little." },
      { front: "Where is the minimum element located in a Min-Heap?", back: "At the root (`index 0`)." }
    ],
    quiz: [
      {
        question: "What is the time complexity of finding the minimum element in a Max-Heap of $n$ elements?",
        options: ["O(1)", "O(log n)", "O(n)", "O(n log n)"],
        correct_index: 2,
        explanation: "In a Max-Heap, the minimum can reside in any of the $\\lceil n/2 \\rceil$ leaves, requiring $O(n)$ scan."
      }
    ]
  },
  "Asymptotic Notation & Master Theorem Analysis": {
    overview:
      "Asymptotic notation ($O$, $\\Omega$, $\\Theta$) describes algorithm growth rates as input size $n \\to \\infty$, while the Master Theorem solves divide-and-conquer recurrences cleanly.",
    key_points: [
      "$O(g(n))$ is an asymptotic upper bound; $\\Omega(g(n))$ is a lower bound; $\\Theta(g(n))$ is a tight bound.",
      "Master Theorem applies to $T(n) = aT(n/b) + f(n)$ with $a \\ge 1, b > 1$, comparing $f(n)$ against $n^{\\log_b a}$."
    ],
    exam_pitfalls: [
      "Master Theorem does NOT directly apply when $a < 1$, $b \\le 1$, or when $f(n)$ differs by a non-polynomial factor (e.g. $n / \\log n$)."
    ],
    formulas: [
      {
        name: "Master Theorem",
        expression: "$$T(n) = aT(n/b) + \\Theta(n^d) \\implies \\begin{cases} \\Theta(n^{\\log_b a}) & d < \\log_b a \\\\ \\Theta(n^d \\log n) & d = \\log_b a \\\\ \\Theta(n^d) & d > \\log_b a \\end{cases}$$",
        note: "Compares work at leaves ($n^{\\log_b a}$) vs work at root ($n^d$)."
      }
    ],
    code_example: null,
    flashcards: [
      { front: "Solve $T(n) = 4T(n/2) + n$ using Master Theorem.", back: "$n^{\\log_2 4} = n^2 > n$, so Case 1 gives $T(n) = \\Theta(n^2)$." },
      { front: "Difference between $O$ and $\\Theta$?", back: "$O$ is an upper bound (worst-at-most); $\\Theta$ bounds both above and below (tight)." }
    ],
    quiz: [
      {
        question: "What is the solution to $T(n) = 2T(n/2) + n$?",
        options: ["O(n)", "Theta(n log n)", "Theta(n^2)", "Theta(log n)"],
        correct_index: 1,
        explanation: "$\\log_2 2 = 1 = d$, which is Master Theorem Case 2: $\\Theta(n \\log n)$."
      }
    ]
  },
  "Dynamic Programming (0/1 Knapsack, LCS, Matrix Chain)": {
    overview:
      "Dynamic Programming solves optimization and counting problems exhibiting optimal substructure and overlapping subproblems by caching subproblem answers (top-down memoization or bottom-up tabulation).",
    key_points: [
      "0/1 Knapsack transitions: `dp[i][w] = max(dp[i-1][w], val[i] + dp[i-1][w - wt[i]])` in $O(nW)$ pseudo-polynomial time.",
      "LCS recurrence: match adds `1 + dp[i-1][j-1]`, mismatch takes `max(dp[i-1][j], dp[i][j-1])`.",
      "Space optimization reduces 2D tables to 1D arrays when transitions only depend on the previous row."
    ],
    exam_pitfalls: [
      "In 1D space-optimized 0/1 Knapsack, you must iterate capacity `w` backwards (`W` down to `wt[i]`) to avoid reusing the same item twice!"
    ],
    formulas: [
      {
        name: "0/1 Knapsack Recurrence",
        expression: "$$dp[i][w] = \\max\\bigl(dp[i-1][w],\\; v_i + dp[i-1][w - w_i]\\bigr)$$",
        note: "Time: $O(nW)$; 1D space: $O(W)$ iterating $w$ in reverse."
      }
    ],
    code_example: {
      language: "python",
      code: "dp = [0] * (W + 1)\nfor wt, val in items:\n    for w in range(W, wt - 1, -1):\n        dp[w] = max(dp[w], val + dp[w - wt])"
    },
    flashcards: [
      { front: "What two properties must a problem have for Dynamic Programming?", back: "Optimal substructure and overlapping subproblems." },
      { front: "Why does 0/1 Knapsack iterate capacity backwards in 1D DP?", back: "To prevent using the current item multiple times (which would solve Unbounded Knapsack instead)." }
    ],
    quiz: [
      {
        question: "What is the time complexity of finding the Longest Common Subsequence (LCS) of strings of length $m$ and $n$?",
        options: ["O(m + n)", "O(m * n)", "O(2^n)", "O(n log n)"],
        correct_index: 1,
        explanation: "Filling the $(m+1) \\times (n+1)$ DP table takes $O(mn)$ time."
      }
    ]
  },
  "Shortest Path Graph Algorithms (Dijkstra, Bellman-Ford)": {
    overview:
      "Single-source shortest path algorithms compute minimum-weight routes from a source vertex: Dijkstra handles non-negative weights greedily, while Bellman-Ford tolerates negative edges and detects negative cycles.",
    key_points: [
      "Dijkstra (with min-heap): $O((V + E) \\log V)$ — fails if edge weights are negative.",
      "Bellman-Ford relaxes all $E$ edges $V - 1$ times in $O(VE)$; a $V$-th relaxation improvement signals a negative-weight cycle.",
      "Floyd-Warshall finds all-pairs shortest paths in $O(V^3)$."
    ],
    exam_pitfalls: [
      "Using Dijkstra on graphs with negative edge weights produces incorrect distances because settled vertices can be reopened."
    ],
    formulas: [
      {
        name: "Edge Relaxation Step",
        expression: "$$\\text{if } d[u] + w(u, v) < d[v] \\implies d[v] = d[u] + w(u, v)$$",
        note: "Dijkstra: $O((V+E)\\log V)$; Bellman-Ford: $O(VE)$."
      }
    ],
    code_example: {
      language: "python",
      code: "import heapq\ndist = {v: float('inf') for v in graph}\ndist[src] = 0\npq = [(0, src)]\nwhile pq:\n    d, u = heapq.heappop(pq)\n    if d > dist[u]: continue\n    for v, w in graph[u]:\n        if d + w < dist[v]:\n            dist[v] = d + w\n            heapq.heappush(pq, (dist[v], v))"
    },
    flashcards: [
      { front: "When does Dijkstra's algorithm fail?", back: "When the graph contains negative-weight edges." },
      { front: "How does Bellman-Ford detect a negative-weight cycle?", back: "If any edge can still be relaxed on the $V$-th pass after $V - 1$ passes." }
    ],
    quiz: [
      {
        question: "Which algorithm finds single-source shortest paths when negative edge weights exist (no negative cycles)?",
        options: ["Dijkstra", "Prim's MST", "Bellman-Ford", "BFS"],
        correct_index: 2,
        explanation: "Bellman-Ford handles negative edge weights safely in $O(VE)$ time."
      }
    ]
  }
};
