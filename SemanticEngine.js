"use strict";

/**
 * Improved Semantic Engine
 * 
 * Enhancements:
 * - Incremental corpus building (addText vs process)
 * - TF-IDF weighting and TextRank extraction
 * - Label-propagation community detection
 * - Graph statistics, pruning, and serialization
 * - Better tokenization (contractions, negation, n-grams, unicode)
 * - TF-IDF weighted cosine similarity
 */
class ImprovedSemanticEngine {
  constructor(options = {}) {
    // --- Configuration ---
    this.stopWords = options.stopWords || new Set([
      'the','a','an','is','are','was','were','be','been','being','have','has','had','do','does','did',
      'will','would','could','should','may','might','must','shall','can','need','dare','ought','used',
      'to','of','in','for','on','with','at','by','from','as','into','through','during','before','after',
      'above','below','between','under','again','further','then','once','here','there','when','where',
      'why','how','all','any','both','each','few','more','most','other','some','such','no','nor','not',
      'only','own','same','so','than','too','very','just','and','but','if','or','because','until','while',
      'this','that','these','those','i','me','my','myself','we','our','ours','ourselves','you','your','yours',
      'yourself','yourselves','he','him','his','himself','she','her','hers','herself','it','its','itself',
      'they','them','their','theirs','themselves','what','which','who','whom','whose','s','t','don','didn',
      'doesn','wasn','weren','haven','hasn','hadn','won','wouldn','couldn','shouldn','isn','aren','ain'
    ]);

    this.windowSize = options.windowSize || 4;
    this.maxNodes = options.maxNodes || 10000;
    this.minFrequency = options.minFrequency || 1;
    this.nGramRange = options.nGramRange || [1, 1];      // [min, max] e.g. [1, 2] for unigrams+bigrams
    this.handleNegation = options.handleNegation || false;
    this.caseSensitive = options.caseSensitive || false;

    // --- State ---
    this.graph = new Map();          // word -> {frequency, neighbors: Map(word->weight), idf}
    this.tokens = [];                // flat token history (for debugging/replay)
    this.totalTokens = 0;
    this.documents = 0;              // number of addText() calls (for IDF)
    this.documentFrequency = new Map(); // word -> number of documents containing it
    this.version = '2.0.0';
  }

  // -------------------------------------------------------------------------
  // Tokenization
  // -------------------------------------------------------------------------

  tokenize(text) {
    if (!text || typeof text !== 'string') return [];

    let processed = this.caseSensitive ? text : text.toLowerCase();

    // Unicode normalization
    processed = processed.normalize('NFC');

    // Expand common contractions
    const contractions = {
      "don't": "do not", "doesn't": "does not", "didn't": "did not",
      "won't": "will not", "wouldn't": "would not", "couldn't": "could not",
      "shouldn't": "should not", "can't": "cannot", "isn't": "is not",
      "aren't": "are not", "wasn't": "was not", "weren't": "were not",
      "haven't": "have not", "hasn't": "has not", "hadn't": "had not",
      "i'm": "i am", "you're": "you are", "he's": "he is", "she's": "she is",
      "it's": "it is", "we're": "we are", "they're": "they are",
      "i've": "i have", "you've": "you have", "we've": "we have", "they've": "they have",
      "i'll": "i will", "you'll": "you will", "he'll": "he will", "she'll": "she will",
      "it'll": "it will", "we'll": "we will", "they'll": "they will",
      "let's": "let us", "that's": "that is", "who's": "who is", "what's": "what is",
      "here's": "here is", "there's": "there is", "where's": "where is", "how's": "how is"
    };

    for (const [contraction, expansion] of Object.entries(contractions)) {
      const regex = new RegExp(`\\b${contraction}\\b`, 'gi');
      processed = processed.replace(regex, expansion);
    }

    // Tag negation: "not good" -> "not_good" so it forms a distinct semantic node
    if (this.handleNegation) {
      processed = processed.replace(
        /\b(not|no|never|none|nobody|nothing|neither|nowhere|hardly|scarcely|barely)\s+(\w+)\b/gi,
        '$1_$2'
      );
    }

    // Strip URLs, emails, and @mentions
    processed = processed
      .replace(/https?:\/\/\S+/g, ' ')
      .replace(/\S+@\S+\.\S+/g, ' ')
      .replace(/@\w+/g, ' ');

    // Keep alphanumeric, spaces, and internal hyphens/apostrophes
    processed = processed.replace(/[^a-z0-9\s'_-]/g, ' ');
    processed = processed.replace(/(?<<!\w)[-_']+|[-_'](?!\w)/g, ' ');

    // Split and filter
    let tokens = processed.split(/\s+/).filter(w => w.length > 1);

    // Stop-word filtering
    tokens = tokens.filter(w => !this.stopWords.has(w.toLowerCase()));

    // N-gram generation
    if (this.nGramRange[1] > 1) {
      const ngrams = [];
      for (let n = this.nGramRange[0]; n <= this.nGramRange[1]; n++) {
        if (n > tokens.length) continue;
        for (let i = 0; i <= tokens.length - n; i++) {
          ngrams.push(tokens.slice(i, i + n).join('_'));
        }
      }
      tokens = ngrams;
    }

    return tokens;
  }

  // -------------------------------------------------------------------------
  // Graph Construction
  // -------------------------------------------------------------------------

  /**
   * Incrementally add text to the corpus. Does NOT clear previous state.
   */
  addText(text, windowSize = this.windowSize) {
    if (windowSize < 1) throw new Error('windowSize must be >= 1');

    const tokens = this.tokenize(text);
    if (tokens.length === 0) return this.graph;

    this.tokens.push(...tokens);
    this.totalTokens += tokens.length;
    this.documents++;

    // Document frequency (for IDF)
    const uniqueInDoc = new Set(tokens);
    for (const word of uniqueInDoc) {
      this.documentFrequency.set(word, (this.documentFrequency.get(word) || 0) + 1);
    }

    // Node frequencies
    for (const word of tokens) {
      if (!this.graph.has(word)) {
        this.graph.set(word, { frequency: 0, neighbors: new Map(), idf: 0 });
      }
      this.graph.get(word).frequency++;
    }

    // Sliding window co-occurrence
    for (let i = 0; i < tokens.length; i++) {
      const word = tokens[i];
      const start = Math.max(0, i - windowSize);
      const end = Math.min(tokens.length - 1, i + windowSize);

      for (let j = start; j <= end; j++) {
        if (i === j) continue;
        const neighbor = tokens[j];
        const dist = Math.abs(i - j);
        const weight = 1 / dist;
        const node = this.graph.get(word);
        node.neighbors.set(neighbor, (node.neighbors.get(neighbor) || 0) + weight);
      }
    }

    // Update IDF scores for all nodes
    for (const [word, data] of this.graph) {
      const df = this.documentFrequency.get(word) || 1;
      data.idf = Math.log(this.documents / df);
    }

    // Memory cap
    if (this.graph.size > this.maxNodes) {
      this.prune();
    }

    return this.graph;
  }

  /**
   * One-shot processing.
   * Clears state, then ingests text.
   */
  process(text, windowSize = this.windowSize) {
    this.clear();
    return this.addText(text, windowSize);
  }

  clear() {
    this.graph.clear();
    this.tokens = [];
    this.totalTokens = 0;
    this.documents = 0;
    this.documentFrequency.clear();
  }

  // -------------------------------------------------------------------------
  // Memory Management
  // -------------------------------------------------------------------------

  prune() {
    // Phase 1: drop nodes below minFrequency
    for (const [word, data] of this.graph) {
      if (data.frequency < this.minFrequency) {
        // Remove back-references
        for (const [neighbor] of data.neighbors) {
          const neighborNode = this.graph.get(neighbor);
          if (neighborNode) neighborNode.neighbors.delete(word);
        }
        this.graph.delete(word);
        this.documentFrequency.delete(word);
      }
    }

    // Phase 2: if still over maxNodes, keep the top frequent nodes
    if (this.graph.size > this.maxNodes) {
      const sorted = Array.from(this.graph.entries())
        .sort((a, b) => a[1].frequency - b[1].frequency)
        .slice(0, this.graph.size - this.maxNodes);

      for (const [word] of sorted) {
        const data = this.graph.get(word);
        for (const [neighbor] of data.neighbors) {
          const neighborNode = this.graph.get(neighbor);
          if (neighborNode) neighborNode.neighbors.delete(word);
        }
        this.graph.delete(word);
        this.documentFrequency.delete(word);
      }
    }
  }

  // -------------------------------------------------------------------------
  // Ranking & Extraction
  // -------------------------------------------------------------------------

  /**
   * TextRank (PageRank on the co-occurrence graph).
   * Returns terms sorted by semantic importance.
   */
  textRank(damping = 0.85, iterations = 30, convergence = 0.0001) {
    const nodes = Array.from(this.graph.keys());
    if (nodes.length === 0) return [];

    const scores = new Map();
    for (const node of nodes) scores.set(node, 1);

    for (let iter = 0; iter < iterations; iter++) {
      let maxDiff = 0;
      const newScores = new Map();

      for (const node of nodes) {
        const data = this.graph.get(node);
        let sum = 0;

        for (const [neighbor, weight] of data.neighbors) {
          const neighborData = this.graph.get(neighbor);
          const neighborOutSum = Array.from(neighborData.neighbors.values())
            .reduce((a, b) => a + b, 0);
          if (neighborOutSum > 0) {
            sum += (weight / neighborOutSum) * scores.get(neighbor);
          }
        }

        const newScore = (1 - damping) + damping * sum;
        newScores.set(node, newScore);
        maxDiff = Math.max(maxDiff, Math.abs(newScore - scores.get(node)));
      }

      for (const [k, v] of newScores) scores.set(k, v);

      if (maxDiff < convergence) break;
    }

    return Array.from(scores.entries())
      .map(([word, score]) => {
        const data = this.graph.get(word);
        return {
          word,
          score,
          frequency: data.frequency,
          tfidf: data.frequency * data.idf
        };
      })
      .sort((a, b) => b.score - a.score);
  }

  /**
   * Top terms by frequency, tfidf, or graph degree.
   */
  getTopTerms(count = 10, metric = 'tfidf') {
    const terms = Array.from(this.graph.entries()).map(([word, data]) => {
      const degree = Array.from(data.neighbors.values()).reduce((a, b) => a + b, 0);
      return {
        word,
        frequency: data.frequency,
        tfidf: data.frequency * data.idf,
        degree
      };
    });

    if (metric === 'tfidf') terms.sort((a, b) => b.tfidf - a.tfidf);
    else if (metric === 'frequency') terms.sort((a, b) => b.frequency - a.frequency);
    else if (metric === 'degree') terms.sort((a, b) => b.degree - a.degree);

    return terms.slice(0, count);
  }

  // -------------------------------------------------------------------------
  // Clustering
  // -------------------------------------------------------------------------

  /**
   * Label Propagation for community detection.
   * Returns arrays of words that form semantic clusters.
   */
  getClusters(iterations = 10) {
    const nodes = Array.from(this.graph.keys());
    if (nodes.length === 0) return [];

    const labels = new Map();
    for (const node of nodes) labels.set(node, node);

    for (let iter = 0; iter < iterations; iter++) {
      let changed = false;
      const order = nodes.slice().sort(() => Math.random() - 0.5);

      for (const node of order) {
        const data = this.graph.get(node);
        if (data.neighbors.size === 0) continue;

        const labelCounts = new Map();
        for (const [neighbor, weight] of data.neighbors) {
          const label = labels.get(neighbor);
          labelCounts.set(label, (labelCounts.get(label) || 0) + weight);
        }

        let bestLabel = labels.get(node);
        let bestCount = -1;
        for (const [label, count] of labelCounts) {
          if (count > bestCount || (count === bestCount && label < bestLabel)) {
            bestCount = count;
            bestLabel = label;
          }
        }

        if (bestLabel !== labels.get(node)) {
          labels.set(node, bestLabel);
          changed = true;
        }
      }

      if (!changed) break;
    }

    const communities = new Map();
    for (const [node, label] of labels) {
      if (!communities.has(label)) communities.set(label, []);
      communities.get(label).push(node);
    }

    return Array.from(communities.values())
      .filter(c => c.length > 1)
      .sort((a, b) => b.length - a.length);
  }

  // -------------------------------------------------------------------------
  // Graph Analytics
  // -------------------------------------------------------------------------

  getStats() {
    const nodes = this.graph.size;
    let directedEdges = 0;
    let totalWeight = 0;
    let maxDegree = 0;
    let totalDegree = 0;

    for (const [, data] of this.graph) {
      const degree = data.neighbors.size;
      directedEdges += degree;
      totalDegree += degree;
      maxDegree = Math.max(maxDegree, degree);
      for (const w of data.neighbors.values()) totalWeight += w;
    }

    const edges = directedEdges / 2;
    const density = nodes > 1 ? (2 * edges) / (nodes * (nodes - 1)) : 0;
    const avgDegree = nodes > 0 ? totalDegree / nodes : 0;

    return {
      nodes,
      edges: Math.floor(edges),
      density: parseFloat(density.toFixed(4)),
      avgDegree: parseFloat(avgDegree.toFixed(2)),
      maxDegree,
      totalWeight: parseFloat(totalWeight.toFixed(2)),
      totalTokens: this.totalTokens,
      documents: this.documents,
      vocabularySize: nodes
    };
  }

  // -------------------------------------------------------------------------
  // Similarity & Retrieval
  // -------------------------------------------------------------------------

  /**
   * TF-IDF weighted cosine similarity between two words' neighbor vectors.
   */
  semanticSimilarity(word1, word2) {
    const n1 = this.graph.get(word1);
    const n2 = this.graph.get(word2);
    if (!n1 || !n2) return 0;

    let dot = 0, mag1 = 0, mag2 = 0;

    const weight = (node, neighborWord) => {
      const w = node.neighbors.get(neighborWord) || 0;
      const idf = this.graph.get(neighborWord)?.idf || 1;
      return w * idf;
    };

    for (const [neighbor] of n1.neighbors) {
      const w = weight(n1, neighbor);
      mag1 += w * w;
    }
    for (const [neighbor] of n2.neighbors) {
      const w = weight(n2, neighbor);
      mag2 += w * w;
    }
    for (const [neighbor] of n1.neighbors) {
      if (n2.neighbors.has(neighbor)) {
        dot += weight(n1, neighbor) * weight(n2, neighbor);
      }
    }

    return (mag1 && mag2) ? dot / (Math.sqrt(mag1) * Math.sqrt(mag2)) : 0;
  }

  getBranches(word, sortBy = 'weight') {
    if (!this.graph.has(word)) return [];
    const data = this.graph.get(word);

    return Array.from(data.neighbors.entries())
      .map(([w, wt]) => {
        const node = this.graph.get(w);
        return {
          word: w,
          weight: wt,
          freq: node.frequency,
          tfidf: node.frequency * node.idf
        };
      })
      .sort((a, b) => {
        if (sortBy === 'weight') return b.weight - a.weight;
        if (sortBy === 'tfidf') return b.tfidf - a.tfidf;
        if (sortBy === 'freq') return b.freq - a.freq;
        return b.weight - a.weight;
      });
  }

  // -------------------------------------------------------------------------
  // Serialization
  // -------------------------------------------------------------------------

  exportGraph() {
    const payload = {
      version: this.version,
      documents: this.documents,
      totalTokens: this.totalTokens,
      nodes: {}
    };

    for (const [word, data] of this.graph) {
      payload.nodes[word] = {
        frequency: data.frequency,
        idf: data.idf,
        neighbors: Array.from(data.neighbors.entries())
      };
    }

    return JSON.stringify(payload);
  }

  importGraph(json) {
    const data = JSON.parse(json);
    this.clear();
    this.documents = data.documents || 0;
    this.totalTokens = data.totalTokens || 0;

    for (const [word, nodeData] of Object.entries(data.nodes)) {
      this.graph.set(word, {
        frequency: nodeData.frequency,
        idf: nodeData.idf || 0,
        neighbors: new Map(nodeData.neighbors)
      });
      this.documentFrequency.set(word, this.documents);
    }

    return this.graph;
  }
}
