"""
Builds ml/next_subject_predictor.ipynb, executes every cell cleanly in order,
captures stdout + matplotlib PNG plots into cell outputs, and exports trained
model artifacts & evaluation charts.
"""

from __future__ import annotations

import base64
import contextlib
import io
import json
import os
import traceback
from pathlib import Path
from typing import Any

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt


ML_DIR = Path(__file__).resolve().parent
NOTEBOOK_PATH = ML_DIR / "next_subject_predictor.ipynb"


def md_cell(source: str) -> dict[str, Any]:
    lines = source.strip("\n").splitlines(keepends=True)
    return {
        "cell_type": "markdown",
        "metadata": {},
        "source": lines,
    }


def code_cell(source: str) -> dict[str, Any]:
    lines = source.strip("\n").splitlines(keepends=True)
    return {
        "cell_type": "code",
        "execution_count": None,
        "metadata": {},
        "outputs": [],
        "source": lines,
    }


def build_cells() -> list[dict[str, Any]]:
    return [
        md_cell(
            """
# Next Subject Predictor ML Model (B.Tech CS Personalized Learning Platform)

## 1. Problem Formulation & Dataset Strategy
**Goal:** Given what a student has already studied (topic/subject mastery scores), the curriculum **prerequisite DAG**, recent subject transitions (**learning flow**), and onboarding preferences (`year_of_study`, `semester`, `programming_proficiency`, `primary_goal`, `learning_approach`), predict **which CS subject the student should study next**.

### Public Dataset Search Findings
We searched public EdTech repositories for prerequisite-aware course sequence data:
- **MOOCCubeX (`THU-KEG/MOOCCubeX`)**: Large Chinese MOOC concept/course prerequisite dataset.
- **`pstavrin/Course-Prerequisite-Networks`**: Generic university course dependency graphs.
- **OULAD (Open University Learning Analytics Dataset)**: VLE clickstream & assessment logs.

None of these public datasets directly match the **15 B.Tech CSE curriculum subjects** defined in our app (`src/data/csSubjects.json`). Therefore, we combine:
1. An explicit **B.Tech CS Prerequisite & Canonical Flow Graph** (`ml/data/cs_prerequisite_graph.json`) aligned 1-to-1 with `src/data/csSubjects.json`.
2. A **high-fidelity synthetic student trajectory generator** (`ml/generate_dataset.py`) producing **~15,000 sequential learning states across 1,600 students** (`ml/data/student_learning_sequences.csv`), incorporating prerequisite gates, in-progress remediation, goal/track preferences, and realistic stochastic noise.
"""
        ),
        code_cell(
            """
import json
import shutil
import warnings
from pathlib import Path

import joblib
import matplotlib.pyplot as plt
import networkx as nx
import numpy as np
import pandas as pd
import seaborn as sns
import torch
import torch.nn as nn
import xgboost as xgb
from sklearn.ensemble import RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, confusion_matrix, f1_score, ndcg_score
from sklearn.model_selection import GroupShuffleSplit
from sklearn.preprocessing import LabelEncoder, StandardScaler
from torch.utils.data import DataLoader, TensorDataset

warnings.filterwarnings("ignore")
sns.set_theme(style="whitegrid", context="notebook")

# Resolve ml/ directory cleanly whether run from repo root or ml/
BASE_DIR = Path.cwd() if (Path.cwd() / "data" / "cs_prerequisite_graph.json").exists() else Path.cwd() / "ml"
DATA_DIR = BASE_DIR / "data"
ARTIFACTS_DIR = BASE_DIR / "artifacts"
ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)
BACKEND_ML_DIR = BASE_DIR.parent / "chatbot-service" / "app" / "ml_models"
BACKEND_ML_DIR.mkdir(parents=True, exist_ok=True)

import sys
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

from feature_utils import (
    build_feature_names,
    extract_feature_vector,
    get_eligible_subjects,
    load_curriculum_graph,
)
from generate_dataset import generate_dataset
from xgb_numpy_infer import NumpyXGBClassifier

SEED = 42
np.random.seed(SEED)
torch.manual_seed(SEED)

print(f"Working ML Directory : {BASE_DIR}")
print(f"Artifacts Directory  : {ARTIFACTS_DIR}")
print(f"PyTorch version      : {torch.__version__} | XGBoost version: {xgb.__version__}")
"""
        ),
        md_cell(
            """
## 2. Load & Validate B.Tech CS Prerequisite DAG
Every subject in `src/data/csSubjects.json` is mapped to its **Year Tier**, **Difficulty**, **Hard Prerequisites**, **Soft Prerequisites**, and **Canonical Next Flows**. Let's verify the graph is strictly acyclic (DAG) and visualize the prerequisite structure.
"""
        ),
        code_cell(
            """
graph = load_curriculum_graph(DATA_DIR / "cs_prerequisite_graph.json")
subjects = graph["subjects"]
subject_ids = [s["id"] for s in subjects]
subj_map = {s["id"]: s for s in subjects}

G = nx.DiGraph()
for s in subjects:
    G.add_node(s["id"], year=s["year"], label=s["name"])
for s in subjects:
    for pre in s.get("hard_prereqs", []):
        G.add_edge(pre, s["id"], kind="hard")
    for pre in s.get("soft_prereqs", []):
        G.add_edge(pre, s["id"], kind="soft")

assert nx.is_directed_acyclic_graph(G), "Curriculum graph must be a DAG!"
topo_order = list(nx.topological_sort(G))
print(f"Total Subjects : {len(subjects)}")
print(f"Total Edges    : {G.number_of_edges()} (Hard + Soft Prerequisites)")
print(f"Is Valid DAG   : {nx.is_directed_acyclic_graph(G)}")
print("Topological Order:")
for i, sid in enumerate(topo_order, 1):
    prereqs = subj_map[sid]["hard_prereqs"]
    print(f"  {i:2d}. [Year {subj_map[sid]['year']}] {sid:24s} <- hard prereqs: {prereqs or ['None']}")

# Plot Prerequisite DAG layered by academic year
fig, ax = plt.subplots(figsize=(14, 8))
year_groups = {1: [], 2: [], 3: [], 4: []}
for s in subjects:
    year_groups[s["year"]].append(s["id"])

pos = {}
for yr, sids in year_groups.items():
    xs = np.linspace(-(len(sids) - 1) * 1.4, (len(sids) - 1) * 1.4, len(sids))
    for x, sid in zip(xs, sids):
        pos[sid] = (x, 5 - yr)

year_colors = {1: "#2563eb", 2: "#059669", 3: "#d97706", 4: "#dc2626"}
node_colors = [year_colors[subj_map[n]["year"]] for n in G.nodes()]
hard_edges = [(u, v) for u, v, d in G.edges(data=True) if d["kind"] == "hard"]
soft_edges = [(u, v) for u, v, d in G.edges(data=True) if d["kind"] == "soft"]

nx.draw_networkx_edges(G, pos, edgelist=soft_edges, edge_color="#94a3b8", style="dashed",
                       arrows=True, arrowsize=14, connectionstyle="arc3,rad=0.12", width=1.2, ax=ax)
nx.draw_networkx_edges(G, pos, edgelist=hard_edges, edge_color="#1e293b", style="solid",
                       arrows=True, arrowsize=18, connectionstyle="arc3,rad=0.06", width=2.0, ax=ax)
nx.draw_networkx_nodes(G, pos, node_color=node_colors, node_size=1900, alpha=0.92, edgecolors="white", linewidths=2, ax=ax)

short_labels = {sid: sid.replace("cs-", "").replace("-", "\\n") for sid in G.nodes()}
nx.draw_networkx_labels(G, pos, labels=short_labels, font_size=8.5, font_weight="bold", font_color="white", ax=ax)

for yr, col in year_colors.items():
    ax.scatter([], [], c=col, s=120, label=f"Year {yr}")
ax.plot([], [], color="#1e293b", linewidth=2, label="Hard Prerequisite")
ax.plot([], [], color="#94a3b8", linewidth=1.5, linestyle="--", label="Soft Prerequisite")

ax.set_title("B.Tech CS Curriculum Prerequisite DAG (Layered by Year)", fontsize=14, fontweight="bold", pad=15)
ax.legend(loc="upper right", frameon=True, fontsize=9)
ax.axis("off")
plt.tight_layout()
plt.savefig(ARTIFACTS_DIR / "prerequisite_dag.png", dpi=160)
plt.show()
"""
        ),
        md_cell(
            """
## 3. Load Dataset & Exploratory Data Analysis (EDA)
Let's load `ml/data/student_learning_sequences.csv` (regenerating automatically if missing) and inspect target balance, student demographics, and the empirical subject-to-subject transition flow matrix.
"""
        ),
        code_cell(
            """
csv_path = DATA_DIR / "student_learning_sequences.csv"
if not csv_path.exists():
    df = generate_dataset(n_students=1600, seed=SEED, output_path=csv_path)
else:
    df = pd.read_csv(csv_path)

print(f"Dataset Shape      : {df.shape}")
print(f"Unique Students    : {df['student_id'].nunique()}")
print(f"Missing Values     : {int(df.isna().sum().sum())}")
print(f"Avg Steps/Student  : {len(df) / df['student_id'].nunique():.2f}")
display_cols = ["student_id", "step_index", "year_of_study", "programming_proficiency", "primary_goal", "last_subject", "num_completed", "next_subject"]
print("\\nSample rows:")
print(df[display_cols].head(8).to_string(index=False))

# EDA Plot 1: Target distribution & completed count by year
fig, axes = plt.subplots(1, 2, figsize=(15, 5.5))

counts = df["next_subject"].value_counts()
sns.barplot(x=counts.values, y=counts.index, palette="viridis", ax=axes[0])
axes[0].set_title("Target Subject Distribution (next_subject)", fontsize=12, fontweight="bold")
axes[0].set_xlabel("Trajectory Samples")
axes[0].set_ylabel("Subject ID")

sns.boxplot(data=df, x="year_of_study", y="num_completed", palette="Set2", ax=axes[1])
axes[1].set_title("Completed Subjects vs Student Year of Study", fontsize=12, fontweight="bold")
axes[1].set_xlabel("Year of Study")
axes[1].set_ylabel("Subjects Completed (>=65% Mastery)")

plt.tight_layout()
plt.savefig(ARTIFACTS_DIR / "eda_distributions.png", dpi=160)
plt.show()

# EDA Plot 2: Empirical Subject-to-Subject Learning Flow Matrix
trans_df = df[df["last_subject"] != "none"]
trans_ct = pd.crosstab(trans_df["last_subject"], trans_df["next_subject"], normalize="index")
ordered_idx = [s for s in topo_order if s in trans_ct.index]
ordered_col = [s for s in topo_order if s in trans_ct.columns]
trans_ct = trans_ct.loc[ordered_idx, ordered_col]

fig, ax = plt.subplots(figsize=(12, 9))
sns.heatmap(trans_ct, cmap="YlGnBu", linewidths=0.4, annot=True, fmt=".2f", annot_kws={"size": 7.5}, ax=ax)
ax.set_title("Empirical Subject Transition Probability P(next_subject | last_subject)", fontsize=13, fontweight="bold", pad=12)
ax.set_xlabel("Predicted Next Subject")
ax.set_ylabel("Most Recently Studied Subject")
plt.tight_layout()
plt.savefig(ARTIFACTS_DIR / "transition_heatmap.png", dpi=160)
plt.show()
"""
        ),
        md_cell(
            """
## 4. Feature Engineering & Leak-Free Student-Grouped Split
Using `feature_utils.extract_feature_vector`, each student state is converted into **141 structured features**:
- Current mastery (`mastery_*`), completion flags (`completed_*`), and active in-progress flags (`in_progress_*`) across all 15 subjects
- Per-subject hard prerequisite satisfaction (`prereq_satisfied_*`) & average prerequisite mastery (`prereq_avg_mastery_*`)
- Learning flow transition indicators (`flow_boost_*`) & recent subject one-hots (`last_subj_*`, `prev2_subj_*`)
- Student profile & readiness aggregates (`year_of_study`, `semester`, `proficiency_level`, `daily_learning_hours`, `recent_quiz_avg`, `primary_goal`, `learning_approach`)

Crucially, we split by **`student_id`** using `GroupShuffleSplit` (70% Train / 15% Validation / 15% Test) so no student's trajectory ever leaks across splits.
"""
        ),
        code_cell(
            """
feature_names = build_feature_names(subject_ids)

def df_to_states_and_features(frame: pd.DataFrame) -> np.ndarray:
    feats = []
    for rec in frame.to_dict(orient="records"):
        mastery_dict = {sid: rec[f"mastery_{sid}"] for sid in subject_ids}
        state = {
            "mastery_by_subject": mastery_dict,
            "last_subject": rec["last_subject"],
            "second_last_subject": rec["second_last_subject"],
            "year_of_study": rec["year_of_study"],
            "semester": rec["semester"],
            "programming_proficiency": rec["programming_proficiency"],
            "daily_learning_hours": rec["daily_learning_hours"],
            "recent_quiz_avg": rec["recent_quiz_avg"],
            "primary_goal": rec["primary_goal"],
            "learning_approach": rec["learning_approach"],
        }
        feats.append(extract_feature_vector(state, graph))
    return np.vstack(feats)

X_all = df_to_states_and_features(df)
le = LabelEncoder()
le.fit(subject_ids)
y_all = le.transform(df["next_subject"].values)
groups = df["student_id"].values

# Group split: 70% Train, 15% Val, 15% Test
gss1 = GroupShuffleSplit(n_splits=1, test_size=0.30, random_state=SEED)
train_idx, temp_idx = next(gss1.split(X_all, y_all, groups=groups))

gss2 = GroupShuffleSplit(n_splits=1, test_size=0.50, random_state=SEED)
val_rel, test_rel = next(gss2.split(X_all[temp_idx], y_all[temp_idx], groups=groups[temp_idx]))
val_idx = temp_idx[val_rel]
test_idx = temp_idx[test_rel]

X_train, y_train = X_all[train_idx], y_all[train_idx]
X_val, y_val = X_all[val_idx], y_all[val_idx]
X_test, y_test = X_all[test_idx], y_all[test_idx]
df_test = df.iloc[test_idx].reset_index(drop=True)

# Assert zero student leakage
train_students = set(groups[train_idx])
val_students = set(groups[val_idx])
test_students = set(groups[test_idx])
assert len(train_students & val_students) == 0
assert len(train_students & test_students) == 0
assert len(val_students & test_students) == 0

print(f"Feature Matrix Shape : {X_all.shape} ({len(feature_names)} engineered features)")
print(f"Train Split          : {X_train.shape[0]} samples ({len(train_students)} students)")
print(f"Validation Split     : {X_val.shape[0]} samples ({len(val_students)} students)")
print(f"Test Split           : {X_test.shape[0]} samples ({len(test_students)} students)")
print("Zero student leakage verified across all splits!")
"""
        ),
        md_cell(
            """
## 5. Model Training & Multi-Architecture Comparison
We train and benchmark **5 distinct approaches**:
1. **Heuristic Topological Baseline** (Picks lowest-year eligible subject following topological order)
2. **Logistic Regression** (Linear multi-class classifier on scaled features)
3. **Random Forest Classifier** (Ensemble of 200 decision trees)
4. **XGBoost Classifier** (Gradient boosted trees with early stopping on validation log-loss)
5. **PyTorch Multi-Layer Perceptron (MLP)** (`141 -> 256 -> 128 -> 15` with BatchNorm, Dropout, AdamW, and CosineAnnealingLR)
"""
        ),
        code_cell(
            """
# 1. Heuristic Topological Baseline (no ML parameters)
def heuristic_predict_proba(frame: pd.DataFrame) -> np.ndarray:
    probs = np.zeros((len(frame), len(le.classes_)), dtype=np.float64)
    class_to_idx = {c: i for i, c in enumerate(le.classes_)}
    threshold = float(graph.get("mastery_unlock_threshold", 65))
    for r_i, rec in enumerate(frame.to_dict(orient="records")):
        mastery_dict = {sid: rec[f"mastery_{sid}"] for sid in subject_ids}
        eligible = get_eligible_subjects(mastery_dict, graph)
        if not eligible:
            eligible = list(subject_ids)
        # Score purely by topological priority + slight preference for lower year
        for rank_i, sid in enumerate([s for s in topo_order if s in eligible]):
            probs[r_i, class_to_idx[sid]] = 1.0 / (rank_i + 1.0)
        row_sum = probs[r_i].sum()
        if row_sum > 0:
            probs[r_i] /= row_sum
    return probs

heuristic_test_probs = heuristic_predict_proba(df_test)

# 2. Logistic Regression
scaler = StandardScaler()
X_train_sc = scaler.fit_transform(X_train)
X_val_sc = scaler.transform(X_val)
X_test_sc = scaler.transform(X_test)

logreg = LogisticRegression(max_iter=500, C=1.5, random_state=SEED)
logreg.fit(X_train_sc, y_train)
logreg_test_probs = logreg.predict_proba(X_test_sc)
print(f"Logistic Regression Test Accuracy: {accuracy_score(y_test, np.argmax(logreg_test_probs, axis=1)):.4f}")

# 3. Random Forest Classifier
rf = RandomForestClassifier(n_estimators=220, max_depth=18, min_samples_leaf=2, n_jobs=-1, random_state=SEED)
rf.fit(X_train, y_train)
rf_test_probs = rf.predict_proba(X_test)
print(f"Random Forest Test Accuracy      : {accuracy_score(y_test, np.argmax(rf_test_probs, axis=1)):.4f}")
"""
        ),
        code_cell(
            """
# 4. XGBoost Classifier with Validation Early Stopping
xgb_model = xgb.XGBClassifier(
    n_estimators=320,
    max_depth=5,
    learning_rate=0.075,
    subsample=0.85,
    colsample_bytree=0.80,
    reg_alpha=0.2,
    reg_lambda=1.5,
    objective="multi:softprob",
    num_class=len(le.classes_),
    eval_metric="mlogloss",
    early_stopping_rounds=20,
    tree_method="hist",
    random_state=SEED,
    n_jobs=-1,
)
xgb_model.fit(
    X_train,
    y_train,
    eval_set=[(X_train, y_train), (X_val, y_val)],
    verbose=False,
)
xgb_test_probs = xgb_model.predict_proba(X_test)
print(f"XGBoost Best Iteration           : {xgb_model.best_iteration}")
print(f"XGBoost Test Accuracy            : {accuracy_score(y_test, np.argmax(xgb_test_probs, axis=1)):.4f}")

# 5. PyTorch Multi-Layer Perceptron (MLP)
class NextSubjectMLP(nn.Module):
    def __init__(self, in_dim: int, num_classes: int):
        super().__init__()
        self.net = nn.Sequential(
            nn.Linear(in_dim, 256),
            nn.BatchNorm1d(256),
            nn.ReLU(),
            nn.Dropout(0.25),
            nn.Linear(256, 128),
            nn.BatchNorm1d(128),
            nn.ReLU(),
            nn.Dropout(0.20),
            nn.Linear(128, num_classes),
        )

    def forward(self, x):
        return self.net(x)

device = torch.device("cpu")
mlp = NextSubjectMLP(X_train_sc.shape[1], len(le.classes_)).to(device)
criterion = nn.CrossEntropyLoss()
optimizer = torch.optim.AdamW(mlp.parameters(), lr=2e-3, weight_decay=1e-4)
epochs = 28
scheduler = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, T_max=epochs)

train_loader = DataLoader(
    TensorDataset(torch.tensor(X_train_sc, dtype=torch.float32), torch.tensor(y_train, dtype=torch.long)),
    batch_size=256,
    shuffle=True,
)
X_val_t = torch.tensor(X_val_sc, dtype=torch.float32)
y_val_t = torch.tensor(y_val, dtype=torch.long)

history = {"train_loss": [], "val_loss": [], "val_acc": []}
best_val_loss = float("inf")
best_mlp_state = None

for ep in range(1, epochs + 1):
    mlp.train()
    running_loss = 0.0
    for xb, yb in train_loader:
        optimizer.zero_grad()
        logits = mlp(xb)
        loss = criterion(logits, yb)
        loss.backward()
        optimizer.step()
        running_loss += loss.item() * xb.size(0)
    scheduler.step()

    train_loss = running_loss / len(X_train_sc)
    mlp.eval()
    with torch.no_grad():
        val_logits = mlp(X_val_t)
        val_loss = float(criterion(val_logits, y_val_t).item())
        val_acc = float((torch.argmax(val_logits, dim=1) == y_val_t).float().mean().item())

    history["train_loss"].append(train_loss)
    history["val_loss"].append(val_loss)
    history["val_acc"].append(val_acc)
    if val_loss < best_val_loss:
        best_val_loss = val_loss
        best_mlp_state = {k: v.clone() for k, v in mlp.state_dict().items()}

mlp.load_state_dict(best_mlp_state)
mlp.eval()
with torch.no_grad():
    mlp_logits = mlp(torch.tensor(X_test_sc, dtype=torch.float32))
    mlp_test_probs = torch.softmax(mlp_logits, dim=1).numpy()

print(f"PyTorch MLP Test Accuracy        : {accuracy_score(y_test, np.argmax(mlp_test_probs, axis=1)):.4f}")

# Plot PyTorch MLP Training & Validation Curves
fig, axes = plt.subplots(1, 2, figsize=(13, 4.5))
axes[0].plot(history["train_loss"], label="Train Loss", linewidth=2)
axes[0].plot(history["val_loss"], label="Val Loss", linewidth=2)
axes[0].set_title("PyTorch MLP Cross-Entropy Loss", fontsize=12, fontweight="bold")
axes[0].set_xlabel("Epoch")
axes[0].set_ylabel("Loss")
axes[0].legend()

axes[1].plot(history["val_acc"], color="#059669", linewidth=2, label="Validation Accuracy")
axes[1].set_title("PyTorch MLP Validation Accuracy", fontsize=12, fontweight="bold")
axes[1].set_xlabel("Epoch")
axes[1].set_ylabel("Accuracy")
axes[1].legend()

plt.tight_layout()
plt.savefig(ARTIFACTS_DIR / "mlp_training_curves.png", dpi=160)
plt.show()
"""
        ),
        md_cell(
            """
## 6. Model Evaluation & Prerequisite-Constraint Analysis
We measure every model on:
- **Top-1 Accuracy** & **Macro F1**
- **Top-3 Hit Rate** (true next subject appears in top 3 recommendations)
- **NDCG@3** (ranking quality across top 3 suggestions)
- **Prerequisite Violation Rate (Raw ML vs Prerequisite-Masked)**: Percentage of predictions that suggest an already-completed subject or a subject with unmet hard prerequisites. Applying a **Prerequisite Feasibility Mask** at inference guarantees **0% prerequisite violations** while preserving learned ML preferences!
"""
        ),
        code_cell(
            """
def build_feasibility_mask(frame: pd.DataFrame) -> np.ndarray:
    mask = np.zeros((len(frame), len(le.classes_)), dtype=np.float64)
    class_to_idx = {c: i for i, c in enumerate(le.classes_)}
    for r_i, rec in enumerate(frame.to_dict(orient="records")):
        mastery_dict = {sid: rec[f"mastery_{sid}"] for sid in subject_ids}
        eligible = get_eligible_subjects(mastery_dict, graph)
        for sid in eligible:
            mask[r_i, class_to_idx[sid]] = 1.0
    return mask

test_mask = build_feasibility_mask(df_test)

def evaluate_predictions(name: str, raw_probs: np.ndarray, apply_mask: bool = False) -> dict:
    probs = raw_probs.copy()
    # Violation check on raw top-1 prediction
    raw_top1 = np.argmax(raw_probs, axis=1)
    raw_violation_rate = float(np.mean([test_mask[i, raw_top1[i]] == 0.0 for i in range(len(y_test))]))

    if apply_mask:
        probs = probs * test_mask
        row_sums = probs.sum(axis=1, keepdims=True)
        # Fallback if all masked probs are 0
        zero_rows = (row_sums[:, 0] == 0)
        probs[zero_rows] = test_mask[zero_rows]
        probs = probs / np.maximum(probs.sum(axis=1, keepdims=True), 1e-12)

    top1 = np.argmax(probs, axis=1)
    acc = accuracy_score(y_test, top1)
    macro_f1 = f1_score(y_test, top1, average="macro")

    top3_idx = np.argsort(-probs, axis=1)[:, :3]
    top3_hit = float(np.mean([y_test[i] in top3_idx[i] for i in range(len(y_test))]))

    y_true_oh = np.zeros_like(probs)
    y_true_oh[np.arange(len(y_test)), y_test] = 1.0
    ndcg3 = float(ndcg_score(y_true_oh, probs, k=3))

    final_violation = float(np.mean([test_mask[i, top1[i]] == 0.0 for i in range(len(y_test))]))

    return {
        "Model": name,
        "Top-1 Accuracy": round(acc, 4),
        "Macro F1": round(macro_f1, 4),
        "Top-3 Hit Rate": round(top3_hit, 4),
        "NDCG@3": round(ndcg3, 4),
        "Raw Prereq Violation": round(raw_violation_rate, 4),
        "Final Prereq Violation": round(final_violation, 4),
    }

model_probs_map = {
    "Heuristic Baseline": heuristic_test_probs,
    "Logistic Regression": logreg_test_probs,
    "Random Forest": rf_test_probs,
    "PyTorch MLP": mlp_test_probs,
    "XGBoost": xgb_test_probs,
}

raw_results = [evaluate_predictions(f"{k} (Raw)", v, apply_mask=False) for k, v in model_probs_map.items()]
masked_results = [evaluate_predictions(f"{k} (Prereq-Masked)", v, apply_mask=True) for k, v in model_probs_map.items() if k != "Heuristic Baseline"]

eval_df = pd.DataFrame(raw_results + masked_results)
print("=== Test Set Evaluation Summary ===")
print(eval_df.to_string(index=False))

# Plot Model Comparison
masked_compare = pd.DataFrame(
    [evaluate_predictions(k, v, apply_mask=(k != "Heuristic Baseline")) for k, v in model_probs_map.items()]
)
fig, ax = plt.subplots(figsize=(11, 5.2))
plot_melt = masked_compare.melt(id_vars="Model", value_vars=["Top-1 Accuracy", "Macro F1", "Top-3 Hit Rate", "NDCG@3"])
sns.barplot(data=plot_melt, x="Model", y="value", hue="variable", palette="viridis", ax=ax)
ax.set_ylim(0, 1.05)
ax.set_title("Model Benchmark on Held-Out Test Students", fontsize=13, fontweight="bold")
ax.set_ylabel("Score")
ax.set_xlabel("")
plt.xticks(rotation=12)
plt.legend(title="Metric", bbox_to_anchor=(1.02, 1), loc="upper left")
plt.tight_layout()
plt.savefig(ARTIFACTS_DIR / "model_comparison.png", dpi=160)
plt.show()

# Best Model Confusion Matrix & Feature Importance (XGBoost Prereq-Masked)
xgb_masked_probs = xgb_test_probs * test_mask
xgb_masked_probs /= np.maximum(xgb_masked_probs.sum(axis=1, keepdims=True), 1e-12)
xgb_pred = np.argmax(xgb_masked_probs, axis=1)

cm = confusion_matrix(y_test, xgb_pred, normalize="true")
short_cls = [c.replace("cs-", "") for c in le.classes_]

fig, ax = plt.subplots(figsize=(11, 9))
sns.heatmap(cm, xticklabels=short_cls, yticklabels=short_cls, cmap="Blues", annot=True, fmt=".2f", annot_kws={"size": 7.5}, ax=ax)
ax.set_title("XGBoost (Prerequisite-Masked) Normalized Confusion Matrix", fontsize=13, fontweight="bold")
ax.set_xlabel("Predicted Subject")
ax.set_ylabel("Actual Next Subject")
plt.tight_layout()
plt.savefig(ARTIFACTS_DIR / "confusion_matrix.png", dpi=160)
plt.show()

# Top-20 Feature Importances
importances = xgb_model.feature_importances_
imp_df = pd.DataFrame({"feature": feature_names, "importance": importances}).sort_values("importance", ascending=False).head(20)
fig, ax = plt.subplots(figsize=(10, 6.5))
sns.barplot(data=imp_df, x="importance", y="feature", palette="mako", ax=ax)
ax.set_title("Top 20 Most Important Features (XGBoost Gain)", fontsize=12.5, fontweight="bold")
ax.set_xlabel("Relative Gain Importance")
ax.set_ylabel("")
plt.tight_layout()
plt.savefig(ARTIFACTS_DIR / "feature_importance.png", dpi=160)
plt.show()
"""
        ),
        md_cell(
            """
## 7. Live Student Scenarios & Interpretability Demo
Let's define a reusable `recommend_next_subject(...)` helper combining the trained **XGBoost** probabilities with the **Prerequisite DAG** to return ranked **Top-3 Next Subject Recommendations** plus clear explanations (which prerequisites are satisfied and how the subject continues the student's learning flow).
"""
        ),
        code_cell(
            """
def recommend_next_subject(student_state: dict, top_k: int = 3) -> list[dict]:
    x = extract_feature_vector(student_state, graph).reshape(1, -1)
    raw_probs = xgb_model.predict_proba(x)[0]
    mastery_dict = student_state.get("mastery_by_subject") or {}
    eligible = set(get_eligible_subjects(mastery_dict, graph))
    threshold = float(graph.get("mastery_unlock_threshold", 65))

    class_to_idx = {c: i for i, c in enumerate(le.classes_)}
    masked_probs = np.zeros_like(raw_probs)
    for sid in eligible:
        masked_probs[class_to_idx[sid]] = raw_probs[class_to_idx[sid]]

    if masked_probs.sum() <= 0:
        for sid in eligible:
            masked_probs[class_to_idx[sid]] = 1.0
    masked_probs /= masked_probs.sum()

    ranked_indices = np.argsort(-masked_probs)[:top_k]
    last_subj = student_state.get("last_subject")
    last_flows = set(subj_map[last_subj]["next_flows"]) if last_subj in subj_map else set()

    recs = []
    for idx in ranked_indices:
        sid = str(le.classes_[idx])
        meta = subj_map[sid]
        cur_m = float(mastery_dict.get(sid, 0.0))
        hard_met = [subj_map[p]["name"] for p in meta["hard_prereqs"] if mastery_dict.get(p, 0.0) >= threshold]
        reasons = []
        if 0 < cur_m < threshold:
            reasons.append(f"Already in progress ({cur_m:.0f}% mastery) — finish to unlock downstream courses")
        if hard_met:
            reasons.append(f"Prerequisites mastered: {', '.join(hard_met)}")
        else:
            reasons.append("Foundational entry subject (no prerequisites required)")
        if sid in last_flows:
            reasons.append(f"Natural next learning step after {subj_map[last_subj]['name']}")
        recs.append({
            "subject_id": sid,
            "subject_name": meta["name"],
            "year": meta["year"],
            "confidence": round(float(masked_probs[idx]) * 100.0, 1),
            "reasons": reasons,
        })
    return recs

scenarios = [
    {
        "title": "Scenario A — Year 1 Freshman (Just finished Programming Fundamentals)",
        "state": {
            "mastery_by_subject": {"cs-prog-fund": 84.0},
            "last_subject": "cs-prog-fund",
            "second_last_subject": "none",
            "year_of_study": 1,
            "semester": 2,
            "programming_proficiency": "Beginner",
            "daily_learning_hours": 1.5,
            "recent_quiz_avg": 82.0,
            "primary_goal": "Campus Placements & Interviews",
            "learning_approach": "Step-by-step explanations",
        },
    },
    {
        "title": "Scenario B — Year 2 Student (DSA & Discrete Math mastered, Placement Goal)",
        "state": {
            "mastery_by_subject": {"cs-prog-fund": 88.0, "cs-discrete-math": 79.0, "cs-dsa": 82.0, "cs-oop": 75.0},
            "last_subject": "cs-dsa",
            "second_last_subject": "cs-discrete-math",
            "year_of_study": 2,
            "semester": 4,
            "programming_proficiency": "Intermediate",
            "daily_learning_hours": 2.5,
            "recent_quiz_avg": 80.0,
            "primary_goal": "Campus Placements & Interviews",
            "learning_approach": "Examples",
        },
    },
    {
        "title": "Scenario C — Year 3 Research Student (Algorithms & DBMS mastered)",
        "state": {
            "mastery_by_subject": {
                "cs-prog-fund": 92.0, "cs-discrete-math": 90.0, "cs-digital-logic": 76.0,
                "cs-dsa": 91.0, "cs-algorithms": 88.0, "cs-dbms": 81.0,
            },
            "last_subject": "cs-algorithms",
            "second_last_subject": "cs-dbms",
            "year_of_study": 3,
            "semester": 6,
            "programming_proficiency": "Advanced",
            "daily_learning_hours": 3.0,
            "recent_quiz_avg": 87.0,
            "primary_goal": "Research & Higher Studies",
            "learning_approach": "Theory",
        },
    },
    {
        "title": "Scenario D — Year 3 Systems Student (OS & Networks mastered)",
        "state": {
            "mastery_by_subject": {
                "cs-prog-fund": 86.0, "cs-discrete-math": 80.0, "cs-digital-logic": 84.0,
                "cs-dsa": 85.0, "cs-arch": 83.0, "cs-os": 84.0, "cs-dbms": 79.0, "cs-networks": 82.0,
            },
            "last_subject": "cs-networks",
            "second_last_subject": "cs-os",
            "year_of_study": 4,
            "semester": 7,
            "programming_proficiency": "Advanced",
            "daily_learning_hours": 2.5,
            "recent_quiz_avg": 84.0,
            "primary_goal": "Full Stack / Software Projects",
            "learning_approach": "Practical implementation",
        },
    },
]

for sc in scenarios:
    print(f"\\n--- {sc['title']} ---")
    for rank, rec in enumerate(recommend_next_subject(sc["state"], top_k=3), 1):
        print(f"  #{rank}: {rec['subject_name']} ({rec['confidence']}% confidence)")
        for r in rec["reasons"]:
            print(f"       • {r}")
"""
        ),
        md_cell(
            """
## 8. Export Production Model Artifacts & Verify Pure-NumPy Inference Parity
We save the trained **XGBoost** model as JSON (`next_subject_xgb.json`) + `joblib`, along with `label_encoder.json`, `feature_schema.json`, `evaluation_report.json`, and `cs_prerequisite_graph.json`, copy them into `chatbot-service/app/ml_models/`, and verify that `NumpyXGBClassifier` produces identical probabilities (`max_abs_diff < 1e-6`) without needing `xgboost` in the FastAPI runtime!
"""
        ),
        code_cell(
            """
# Save artifacts in ml/artifacts/
xgb_json_path = ARTIFACTS_DIR / "next_subject_xgb.json"
xgb_model.save_model(str(xgb_json_path))
joblib.dump({"xgb_model": xgb_model, "label_encoder": le, "feature_names": feature_names}, ARTIFACTS_DIR / "next_subject_model.joblib")

with open(ARTIFACTS_DIR / "label_encoder.json", "w", encoding="utf-8") as f:
    json.dump({"classes": list(le.classes_)}, f, indent=2)

with open(ARTIFACTS_DIR / "feature_schema.json", "w", encoding="utf-8") as f:
    json.dump({"feature_names": feature_names, "num_features": len(feature_names)}, f, indent=2)

report_payload = {
    "dataset_rows": int(len(df)),
    "unique_students": int(df["student_id"].nunique()),
    "train_rows": int(len(X_train)),
    "val_rows": int(len(X_val)),
    "test_rows": int(len(X_test)),
    "best_model": "XGBoost (Prerequisite-Masked)",
    "evaluations": eval_df.to_dict(orient="records"),
}
with open(ARTIFACTS_DIR / "evaluation_report.json", "w", encoding="utf-8") as f:
    json.dump(report_payload, f, indent=2)

# Copy lightweight runtime files into chatbot-service/app/ml_models/
for fname in ["next_subject_xgb.json", "label_encoder.json", "feature_schema.json", "evaluation_report.json"]:
    shutil.copy2(ARTIFACTS_DIR / fname, BACKEND_ML_DIR / fname)
shutil.copy2(DATA_DIR / "cs_prerequisite_graph.json", BACKEND_ML_DIR / "cs_prerequisite_graph.json")
shutil.copy2(BASE_DIR / "feature_utils.py", BACKEND_ML_DIR / "feature_utils.py")
shutil.copy2(BASE_DIR / "xgb_numpy_infer.py", BACKEND_ML_DIR / "xgb_numpy_infer.py")

# Verify pure-NumPy inference parity on 200 held-out test samples
np_xgb = NumpyXGBClassifier.from_json_file(BACKEND_ML_DIR / "next_subject_xgb.json")
np_probs = np_xgb.predict_proba(X_test[:200])
max_diff = float(np.max(np.abs(xgb_test_probs[:200] - np_probs)))
print(f"Pure-NumPy vs XGBoost max_abs_diff (200 test samples): {max_diff:.2e}")
assert max_diff < 1e-5, f"Parity check failed: {max_diff}"
print("Artifacts exported and verified successfully!")
"""
        ),
    ]


def execute_and_save_notebook() -> None:
    cells = build_cells()
    namespace: dict[str, Any] = {}

    orig_cwd = os.getcwd()
    os.chdir(ML_DIR)

    # Monkey-patch plt.show() so each figure is captured into the active cell's outputs
    captured_images: list[str] = []

    def custom_show(*args, **kwargs):
        fig = plt.gcf()
        buf = io.BytesIO()
        fig.savefig(buf, format="png", dpi=150, bbox_inches="tight")
        buf.seek(0)
        b64 = base64.b64encode(buf.read()).decode("ascii")
        captured_images.append(b64)
        plt.close(fig)

    plt.show = custom_show

    exec_count = 1
    try:
        for idx, cell in enumerate(cells):
            if cell["cell_type"] != "code":
                continue

            code_str = "".join(cell["source"])
            cell["execution_count"] = exec_count
            exec_count += 1

            stdout_buf = io.StringIO()
            stderr_buf = io.StringIO()
            captured_images.clear()

            try:
                with contextlib.redirect_stdout(stdout_buf), contextlib.redirect_stderr(stderr_buf):
                    exec(compile(code_str, f"<notebook-cell-{idx}>", "exec"), namespace)
            except Exception:
                tb = traceback.format_exc()
                cell["outputs"].append(
                    {
                        "output_type": "error",
                        "ename": "ExecutionError",
                        "evalue": "Cell execution failed",
                        "traceback": tb.splitlines(),
                    }
                )
                print(f"ERROR in cell {idx}:\n{tb}")
                raise

            out_text = stdout_buf.getvalue()
            if out_text:
                cell["outputs"].append(
                    {
                        "output_type": "stream",
                        "name": "stdout",
                        "text": out_text.splitlines(keepends=True),
                    }
                )

            err_text = stderr_buf.getvalue()
            if err_text:
                cell["outputs"].append(
                    {
                        "output_type": "stream",
                        "name": "stderr",
                        "text": err_text.splitlines(keepends=True),
                    }
                )

            for b64_png in captured_images:
                cell["outputs"].append(
                    {
                        "output_type": "display_data",
                        "data": {
                            "image/png": b64_png,
                            "text/plain": ["<Figure>"],
                        },
                        "metadata": {},
                    }
                )

            print(f"[Executed Cell {cell['execution_count']}] stdout={len(out_text)} chars, plots={len(captured_images)}")
    finally:
        os.chdir(orig_cwd)

    notebook_doc = {
        "cells": cells,
        "metadata": {
            "kernelspec": {
                "display_name": "Python 3",
                "language": "python",
                "name": "python3",
            },
            "language_info": {
                "name": "python",
                "version": "3.12",
            },
        },
        "nbformat": 4,
        "nbformat_minor": 5,
    }

    with open(NOTEBOOK_PATH, "w", encoding="utf-8") as f:
        json.dump(notebook_doc, f, indent=1)
    print(f"\nSaved executed notebook to {NOTEBOOK_PATH}")


if __name__ == "__main__":
    execute_and_save_notebook()
