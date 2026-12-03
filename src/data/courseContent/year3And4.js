export const YEAR_3_AND_4_CONTENT = {
  "Process Scheduling Algorithms & Context Switches": {
    overview:
      "The OS CPU scheduler selects which ready process runs next on a core, balancing throughput, turnaround time, waiting time, and response time.",
    key_points: [
      "FCFS is simple but suffers from the convoy effect; SJF/SRTF minimizes average waiting time but risks starvation.",
      "Round Robin (RR) gives each process a fixed time quantum $q$, ensuring fairness and low response time for interactive systems.",
      "Context switching saves PCB state (registers, PC, page table base) and restores the next process's PCB, adding direct + cache-flush overhead."
    ],
    exam_pitfalls: [
      "Setting Round Robin quantum $q$ too small increases context-switch overhead; too large degrades RR into FCFS."
    ],
    formulas: [
      {
        name: "Turnaround & Waiting Time",
        expression: "$$\\text{TAT} = \\text{Completion} - \\text{Arrival}, \\quad \\text{WT} = \\text{TAT} - \\text{Burst}$$",
        note: "Core metrics in OS scheduling numericals."
      }
    ],
    code_example: null,
    flashcards: [
      { front: "Which scheduling algorithm minimizes average waiting time (assuming known burst times)?", back: "Shortest Remaining Time First (SRTF) / Shortest Job First (SJF)." },
      { front: "What is the Convoy Effect?", back: "Short CPU-bound processes getting stuck waiting behind one long CPU-bound process in FCFS." }
    ],
    quiz: [
      {
        question: "Which metric equals `Turnaround Time - Burst Time`?",
        options: ["Response Time", "Waiting Time", "Throughput", "Context Switch Overhead"],
        correct_index: 1,
        explanation: "Waiting time is the total time a process spends ready in the queue waiting for the CPU."
      }
    ]
  },
  "Concurrency Synchronization (Semaphores, Mutexes, Monitors)": {
    overview:
      "Synchronization primitives coordinate concurrent threads accessing shared state to prevent race conditions while avoiding deadlock and starvation.",
    key_points: [
      "A critical section must satisfy Mutual Exclusion, Progress, and Bounded Waiting.",
      "A Mutex has ownership (only the locking thread unlocks it); a Counting Semaphore signals across $N$ available resources using `wait(P)` and `signal(V)`.",
      "Monitors bundle shared data, condition variables, and implicit mutual exclusion into a high-level construct."
    ],
    exam_pitfalls: [
      "Reversing `wait(mutex)` and `wait(empty)` in Producer-Consumer causes an immediate deadlock."
    ],
    formulas: [
      {
        name: "Semaphore Operations",
        expression: "$$P(S): \\text{while } (S \\le 0) \\text{ block};\\; S--; \\qquad V(S): S++$$",
        note: "Both operations execute atomically."
      }
    ],
    code_example: {
      language: "c",
      code: "pthread_mutex_lock(&lock);\nshared_counter++; // critical section\npthread_mutex_unlock(&lock);"
    },
    flashcards: [
      { front: "Key difference between a Mutex and a Binary Semaphore?", back: "A Mutex enforces ownership (same thread must unlock); a Semaphore is a signaling mechanism usable across threads." },
      { front: "Name the 3 requirements for a valid Critical Section solution.", back: "Mutual Exclusion, Progress, and Bounded Waiting." }
    ],
    quiz: [
      {
        question: "In Producer-Consumer, which lock order prevents deadlock when adding an item?",
        options: ["wait(mutex) then wait(empty)", "wait(empty) then wait(mutex)", "signal(full) then wait(mutex)", "Order does not matter"],
        correct_index: 1,
        explanation: "Always acquire the resource slot (`empty`) before locking the buffer `mutex`."
      }
    ]
  },
  "Deadlock Detection, Prevention & Banker's Algorithm": {
    overview:
      "Deadlock occurs when a set of processes are permanently blocked because each holds a resource and waits for another held within the same set.",
    key_points: [
      "Four Coffman conditions must hold simultaneously: Mutual Exclusion, Hold & Wait, No Preemption, Circular Wait.",
      "Breaking any ONE Coffman condition prevents deadlock (e.g., imposing a global lock ordering breaks Circular Wait).",
      "Banker's Algorithm checks if granting a request keeps the system in a Safe State (`Need <= Work`)."
    ],
    exam_pitfalls: [
      "Confusing an Unsafe State with Deadlock—an unsafe state *may* lead to deadlock, whereas a safe state guarantees a deadlock-free execution sequence."
    ],
    formulas: [
      {
        name: "Banker's Need Matrix",
        expression: "$$\\text{Need}[i][j] = \\text{Max}[i][j] - \\text{Allocation}[i][j]$$",
        note: "Process $i$ can finish safely if $\\text{Need}[i] \\le \\text{Work}$."
      }
    ],
    code_example: null,
    flashcards: [
      { front: "List the 4 Coffman conditions for deadlock.", back: "Mutual Exclusion, Hold and Wait, No Preemption, Circular Wait." },
      { front: "Does an Unsafe State always mean the system is deadlocked?", back: "No—it means the OS can no longer *guarantee* avoiding deadlock if all processes demand their max." }
    ],
    quiz: [
      {
        question: "Enforcing a strict ascending order when acquiring multiple mutexes breaks which Coffman condition?",
        options: ["Mutual Exclusion", "No Preemption", "Circular Wait", "Hold and Wait"],
        correct_index: 2,
        explanation: "Global lock ordering makes a cycle in the wait-for graph impossible."
      }
    ]
  },
  "Paging, Segmentation & Page Replacement Algorithms": {
    overview:
      "Virtual memory decouples logical program addresses from physical RAM frames using paging and page tables, swapping cold pages to disk and replacing them on page faults.",
    key_points: [
      "Logical address = `(Page Number p, Offset d)`; Physical address = `(Frame Number f, Offset d)`.",
      "TLB caches recent `p -> f` translations; Effective Access Time (EAT) depends heavily on TLB hit ratio.",
      "FIFO can suffer Belady's Anomaly (more frames = more faults); LRU and Optimal do not."
    ],
    exam_pitfalls: [
      "Forgetting that a TLB miss requires TWO memory accesses (page table lookup + actual data fetch) in single-level paging."
    ],
    formulas: [
      {
        name: "Effective Access Time (with TLB)",
        expression: "$$\\text{EAT} = \\alpha (t_{\\text{TLB}} + t_{\\text{mem}}) + (1 - \\alpha)(t_{\\text{TLB}} + 2 t_{\\text{mem}})$$",
        note: "$\\alpha$ = TLB hit ratio, $t_{\\text{TLB}}$ = TLB lookup, $t_{\\text{mem}}$ = RAM access."
      }
    ],
    code_example: null,
    flashcards: [
      { front: "What is Belady's Anomaly?", back: "In FIFO page replacement, allocating *more* physical frames can paradoxically *increase* page faults." },
      { front: "What happens on a page fault?", back: "OS traps, locates page on disk, loads it into a free/evicted frame, updates page table, and restarts the instruction." }
    ],
    quiz: [
      {
        question: "Which page replacement algorithm is guaranteed never to suffer from Belady's Anomaly?",
        options: ["FIFO", "Random Replacement", "LRU (Least Recently Used)", "Second-Chance FIFO"],
        correct_index: 2,
        explanation: "LRU is a stack algorithm, so increasing frames always keeps fault count non-increasing."
      }
    ]
  },
  "Schema Normalization (1NF, 2NF, 3NF, BCNF)": {
    overview:
      "Normalization decomposes relational tables using functional dependencies to eliminate update, insertion, and deletion anomalies while preserving data integrity.",
    key_points: [
      "1NF: Atomic attribute values (no repeating groups). 2NF: No partial dependency of non-prime attributes on part of a candidate key.",
      "3NF: No transitive dependency (`X -> A` is allowed if `X` is a superkey OR `A` is prime).",
      "BCNF: For every non-trivial FD `X -> Y`, `X` must be a superkey (strictly stronger than 3NF)."
    ],
    exam_pitfalls: [
      "BCNF decomposition is always lossless-join, but NOT always dependency-preserving (whereas 3NF guarantees both!)."
    ],
    formulas: [
      {
        name: "BCNF Condition",
        expression: "$$\\forall (X \\to Y \\text{ non-trivial}),\\; X \\text{ is a superkey}$$",
        note: "3NF relaxes this if $Y$ is a prime attribute."
      }
    ],
    code_example: null,
    flashcards: [
      { front: "What dependency does 2NF eliminate?", back: "Partial functional dependencies (where a non-prime attribute depends on a proper subset of a candidate key)." },
      { front: "Can every relation be decomposed into BCNF with both lossless-join and dependency preservation?", back: "No — BCNF guarantees lossless-join, while 3NF guarantees both lossless-join and dependency preservation." }
    ],
    quiz: [
      {
        question: "A relation in 3NF violates BCNF only when:",
        options: ["A non-prime attribute depends on a candidate key", "A prime attribute depends on a non-superkey", "Attributes are non-atomic", "There are no foreign keys"],
        correct_index: 1,
        explanation: "3NF allows $X \\to A$ when $A$ is prime even if $X$ is not a superkey; BCNF forbids that."
      }
    ]
  },
  "ACID Transaction Guarantees & Isolation Levels": {
    overview:
      "Transactions group database reads and writes into logical units guaranteed by ACID properties, trading off concurrency vs anomalies via SQL isolation levels.",
    key_points: [
      "ACID = Atomicity (all or nothing), Consistency (valid invariants), Isolation (concurrent safety), Durability (survives crashes via WAL).",
      "Anomalies: Dirty Read, Non-Repeatable Read, Phantom Read.",
      "Isolation hierarchy (weakest to strongest): Read Uncommitted -> Read Committed -> Repeatable Read -> Serializable."
    ],
    exam_pitfalls: [
      "Even `Repeatable Read` in standard SQL allows Phantom Reads unless range/gap locks or MVCC snapshots prevent them."
    ],
    formulas: [],
    code_example: {
      language: "sql",
      code: "BEGIN;\nUPDATE accounts SET balance = balance - 100 WHERE id = 1;\nUPDATE accounts SET balance = balance + 100 WHERE id = 2;\nCOMMIT;"
    },
    flashcards: [
      { front: "Which SQL isolation level prevents Dirty Reads but still allows Non-Repeatable Reads?", back: "Read Committed." },
      { front: "What ensures Atomicity and Durability across crashes?", back: "Write-Ahead Logging (WAL) / Undo-Redo recovery." }
    ],
    quiz: [
      {
        question: "What is a Dirty Read?",
        options: ["Reading uncommitted data written by another active transaction that may roll back", "Reading stale cache", "Inserting duplicate keys", "A deadlock between two tables"],
        correct_index: 0,
        explanation: "A dirty read exposes uncommitted intermediate state from another transaction."
      }
    ]
  },
  "TCP Flow Control (Sliding Window) & Congestion Control": {
    overview:
      "TCP provides reliable, ordered byte delivery using Sliding Window flow control (protecting the receiver) and AIMD congestion control (protecting the network).",
    key_points: [
      "Flow control uses receiver-advertised `rwnd`; congestion control maintains sender `cwnd`. Effective window = `min(cwnd, rwnd)`.",
      "Slow Start doubles `cwnd` every RTT until `ssthresh`, then Congestion Avoidance increases `cwnd` linearly (+1 MSS per RTT).",
      "3 Duplicate ACKs trigger Fast Retransmit / Fast Recovery (halves `cwnd`); Timeout drops `cwnd` back to 1 MSS."
    ],
    exam_pitfalls: [
      "Confusing Flow Control (receiver buffer protection via `rwnd`) with Congestion Control (network router protection via `cwnd`)."
    ],
    formulas: [
      {
        name: "Effective Send Window & BDP",
        expression: "$$W_{\\text{eff}} = \\min(\\text{cwnd}, \\text{rwnd}), \\qquad \\text{BDP} = \\text{Bandwidth} \\times \\text{RTT}$$",
        note: "To fully utilize a link, window size should match Bandwidth-Delay Product."
      }
    ],
    code_example: null,
    flashcards: [
      { front: "How does TCP react to 3 Duplicate ACKs vs a Retransmission Timeout?", back: "3 Dup ACKs: Fast Recovery (`cwnd = ssthresh = cwnd/2`). Timeout: `ssthresh = cwnd/2`, `cwnd = 1 MSS` (Slow Start)." },
      { front: "During Slow Start, how fast does `cwnd` grow?", back: "Exponentially — +1 MSS per ACK received, effectively doubling each RTT." }
    ],
    quiz: [
      {
        question: "What determines the maximum unacknowledged bytes a TCP sender can have in flight?",
        options: ["rwnd only", "cwnd only", "min(cwnd, rwnd)", "max(cwnd, rwnd)"],
        correct_index: 2,
        explanation: "Sender must satisfy both receiver capacity (`rwnd`) and network capacity (`cwnd`)."
      }
    ]
  },
  "CAP Theorem, PACELC & Consistency Models": {
    overview:
      "In distributed data stores, network partitions are inevitable—meaning systems must choose between Consistency and Availability during partitions, and between Latency and Consistency during normal operation.",
    key_points: [
      "CAP: During a network Partition (P), choose linearizable Consistency (CP, e.g. ZooKeeper/etcd) or 100% Availability (AP, e.g. Dynamo/Cassandra).",
      "PACELC extends CAP: Else (when no partition), trade off Latency (L) vs Consistency (C).",
      "Quorum rule for strong read-your-writes consistency: $R + W > N$."
    ],
    exam_pitfalls: [
      "Thinking CAP means 'pick 2 of 3 permanently'—partitions (P) cannot be opted out of in distributed networks, so the choice is between C and A *when P occurs*."
    ],
    formulas: [
      {
        name: "Quorum Overlap Condition",
        expression: "$$R + W > N$$",
        note: "With $N$ replicas, read quorum $R$ and write quorum $W$ intersect on at least 1 up-to-date node."
      }
    ],
    code_example: null,
    flashcards: [
      { front: "If $N = 5$ replicas and $W = 3$, what minimum $R$ guarantees reading the latest write?", back: "$R = 3$ (since $3 + 3 = 6 > 5$)." },
      { front: "What does PACELC add beyond CAP?", back: "When there is no partition (E), systems still choose between Latency (L) and Consistency (C)." }
    ],
    quiz: [
      {
        question: "With 3 replicas ($N=3$), write quorum $W=2$, and read quorum $R=2$, which guarantee holds?",
        options: ["Read and write quorums always overlap on at least 1 replica", "Zero latency", "No single point of partition", "Reads require all 3 nodes"],
        correct_index: 0,
        explanation: "$R + W = 4 > 3$, guaranteeing intersection."
      }
    ]
  }
};
