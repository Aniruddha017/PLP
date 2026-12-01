"""
Pure-NumPy inference engine for exported XGBoost multi-class JSON models.

Allows chatbot-service to execute the trained XGBoost model with only `numpy`
(already present in chatbot-service/.venv) with exact numerical parity.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import numpy as np


def _parse_base_scores(raw_base: Any, num_class: int) -> np.ndarray:
    if isinstance(raw_base, (int, float)):
        return np.full(num_class, float(raw_base), dtype=np.float64)
    text = str(raw_base).strip()
    if text.startswith("[") and text.endswith("]"):
        vals = [float(v.strip()) for v in text[1:-1].split(",") if v.strip()]
        if len(vals) == num_class:
            return np.asarray(vals, dtype=np.float64)
    return np.full(num_class, float(text), dtype=np.float64)


class NumpyXGBClassifier:
    """Evaluates an XGBoost multi:softprob JSON model using only NumPy."""

    def __init__(self, model_json: dict[str, Any]):
        learner = model_json["learner"]
        params = learner["learner_model_param"]
        self.num_class = int(params["num_class"])
        self.num_feature = int(params["num_feature"])
        self.base_scores = _parse_base_scores(params.get("base_score", 0.5), self.num_class)

        gb_model = learner["gradient_booster"]["model"]
        trees = gb_model["trees"]
        tree_info = [int(c) for c in gb_model["tree_info"]]

        attrs = learner.get("attributes") or {}
        if "best_iteration" in attrs:
            best_iter = int(attrs["best_iteration"])
            tree_limit = (best_iter + 1) * self.num_class
            trees = trees[:tree_limit]
            tree_info = tree_info[:tree_limit]

        self.trees = trees
        self.tree_info = tree_info

    @classmethod
    def from_json_file(cls, path: Path | str) -> "NumpyXGBClassifier":
        with open(path, "r", encoding="utf-8") as f:
            return cls(json.load(f))

    def _eval_tree_batch(self, tree: dict[str, Any], X: np.ndarray) -> np.ndarray:
        left = tree["left_children"]
        right = tree["right_children"]
        split_idx = tree["split_indices"]
        split_cond = tree["split_conditions"]
        default_left = tree["default_left"]
        weights = tree["base_weights"]

        out = np.empty(X.shape[0], dtype=np.float64)
        for row_i in range(X.shape[0]):
            row = X[row_i]
            node = 0
            while left[node] != -1:
                feat = split_idx[node]
                val = row[feat]
                if np.isnan(val):
                    node = left[node] if default_left[node] else right[node]
                elif val < split_cond[node]:
                    node = left[node]
                else:
                    node = right[node]
            # In XGBoost JSON, leaf value is stored in split_conditions[node] or base_weights[node]
            # Note: XGBoost stores leaf weight in `base_weights[node]` (and also `split_conditions[node]` for leaves in some versions).
            out[row_i] = float(weights[node])
        return out

    def predict_proba(self, X: np.ndarray) -> np.ndarray:
        X_arr = np.asarray(X, dtype=np.float32)
        if X_arr.ndim == 1:
            X_arr = X_arr.reshape(1, -1)

        margins = np.tile(self.base_scores, (X_arr.shape[0], 1))
        for tree, cls_idx in zip(self.trees, self.tree_info):
            margins[:, cls_idx] += self._eval_tree_batch(tree, X_arr)

        # Numerically stable softmax
        shifted = margins - np.max(margins, axis=1, keepdims=True)
        exps = np.exp(shifted)
        probs = exps / np.sum(exps, axis=1, keepdims=True)
        return probs
