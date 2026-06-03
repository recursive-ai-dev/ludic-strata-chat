# Logic and Architecture: Deterministic Conversational Engine

## Overview

The `ludic-strata.html` application is a self-contained, deterministic conversational engine designed for a simulated interaction experience. It operates on fixed rules and content banks to ensure that given the same input, it consistently generates the same response.

## Architecture

The application follows a Model-Presenter-View-Controller (MPVC) pattern:

-   **Model**:
    -   `ConversationState`: Manages conversation history, turn count, player data, and metrics (mood, suspicion).
    -   `CONTENT_BANK`: Static data holding templates, keyword/pattern maps for intents, and word lists for generative filling.
    -   `RulesEngine`: The core logic that processes input, classifies intent, extracts entities, manages state updates, and generates the response.
-   **Presenter** (`ConversationPresenter`): The orchestrator that bridges the View and Model, managing the interaction lifecycle.
-   **View** (`UIRenderer`): Responsible for all DOM interactions, rendering messages, and updating the UI (including the trace panel).
-   **Controller** (`Application`): Manages event binding and triggers the orchestration in the presenter.

## Data Flow (Logic Chain)

When a user submits input, the following sequential process is triggered:

1.  **Input Submission**: `Application` receives input from `UIRenderer`.
2.  **State Recording**: `ConversationPresenter` logs the user's input into `ConversationState`.
3.  **Intent Classification**: `RulesEngine.classifyIntent` tokenizes the input, scores intents based on keyword weights and regex patterns, and selects the winner (alphabetical tie-breaking).
4.  **Entity Extraction**: `RulesEngine.extractEntities` parses the input for specific data (e.g., player name, environmental objects).
5.  **State Updating**: `RulesEngine.updateState` updates metrics (mood, suspicion) based on the classified intent and periodically adds "open loops" to the state.
6.  **Response Generation**: `RulesEngine.generateResponse` selects a template based on the current intent and tone, then `RulesEngine.fillTemplate` deterministically replaces slots (e.g., `{moodWord}`, `{weatherWord}`) using `pickDeterministic` based on conversation history.
7.  **Finalization**: `ConversationPresenter` logs the generated response to `ConversationState`, and `UIRenderer` updates the chat UI and trace panel.

## Deterministic Mechanisms

To achieve determinism without a server-side backend, the system utilizes a custom hashing utility:

-   `stableHash(str)`: A simple FNV-1a hash function that converts string keys (usually based on conversation history + context) into a stable integer.
-   `pickDeterministic(list, key)`: Uses the hash of a key to select an element from a list: `list[hash % list.length]`. This ensures the same key always yields the same choice.
