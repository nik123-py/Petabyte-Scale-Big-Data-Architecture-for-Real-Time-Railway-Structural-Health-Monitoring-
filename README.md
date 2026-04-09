# RAILSENSE: Railway SHM DAS Monitoring Platform

<div align="center">
  <h3>A Petabyte-Scale Big Data Architecture for Real-Time Railway Structural Health Monitoring Utilizing Distributed Acoustic Sensing (DAS).</h3>
</div>

---

## 📖 Table of Contents
1. [Overview & The Big Data Problem](#-overview--the-big-data-problem)
2. [Key Features](#-key-features)
3. [Quick Start Guide](#-quick-start-guide)
4. [System Architecture](#-system-architecture)
5. [The Technology Stack](#-the-technology-stack)
6. [Data Pipeline Breakdown](#-data-pipeline-breakdown)
7. [Synthetic Physics Engine](#-synthetic-physics-engine)
8. [Dashboard Operations](#-dashboard-operations)
9. [Scalability Path](#-scalability-path)
10. [Directory Structure](#-directory-structure)

---

## 🚄 Overview & The Big Data Problem

**Distributed Acoustic Sensing (DAS)** turns standard telecommunications fiber-optic cables running alongside railway tracks into continuous arrays of ultra-sensitive microphones. By shooting coherent laser pulses down the "dark fiber", engineers can detect the exact location and acoustic signature of a passing train, a rockfall, or microscopic track degradation.

**The Problem:** The volume of data generated is catastrophic for conventional databases. A standard 40 km track sampled at 2,000 Hz with 1-meter spatial resolution produces **~228 Megabytes per second** of raw data. This equals roughly **19.6 Terabytes per day**, per interrogator. 

**The Solution:** RAILSENSE is a prototype software architecture that solves the ingestion and processing bottlenecks. Instead of relying on proprietary, black-box vendor software, this project models an enterprise-grade, highly decoupled data pipeline inspired by massive open-source architectures (e.g., Apache Kafka, Apache Spark, HDFS). It proves that a track network can be monitored in true real-time, with sub-50ms latency, without succumbing to fatal Out-Of-Memory (OOM) crashes.

---

## ✨ Key Features

*   **Massive Throughput Simulation:** Safely and continuously processes 228 MB/s of simulated acoustic microstrain arrays.
*   **Decoupled Kafka-Style Brokering:** Isolates the intense raw data production from the classification engines via asynchronous topic partitioning.
*   **Windowed Stream Processing:** Utilizes sliding windows, Phase Unwrapping, and Short-Time Fourier Transforms (STFT) to classify physical events statelessly.
*   **Synthetic Physics Sandbox:** Generates physically plausible acoustic traces modeled on actual dynamics (Trains, Deep Structural Degradation, Impact Shockwaves).
*   **Industrial React UI:** A non-generic, high-density React frontend rejecting "consumer web" aesthetics in favor of a true operational control-room dark theme.
*   **WebSocket State Sync:** Achieves zero-lag 60 FPS dashboard repaints utilizing bidirectional socket connections and HTML5 `<canvas>` rendering.

---

## 🚀 Quick Start Guide

You will need two terminals to launch both the asynchronous Python ingestion pipeline and the React analytics dashboard.

### 1. Start the Backend Pipeline 
The backend handles the synthetic fiber generation, Kafka emulation, DSP stream processing, and hosts the FastAPI WebSocket.

```bash
cd railway-shm/backend

# Create a virtual environment (Optional but Recommended)
python -m venv venv
.\venv\Scripts\activate   # Windows

# Install Dependencies
pip install -r requirements.txt

# Start the Data Pipeline
python main.py
```
*The FastAPI Server runs on `http://localhost:8000`*

### 2. Start the Frontend Operations Dashboard
```bash
cd railway-shm/frontend

# Install node modules
npm install

# Run the Vite Dev Server
npm run dev
```
*The React Dashboard is available at `http://localhost:5173`*

---

## 🏗 System Architecture

The pipeline strictly adheres to decoupled, unidirectional data flow (Lambda Architecture for IoT). Data is never blocked by a slow downstream consumer. 

```mermaid
graph TD
    A[DAS Interrogator ODH4] -->|Raw Optical Phase| B(Edge Nodes: DSP)
    B -->|Serialized Avro Packets| C{Kafka Cluster 8 Partitions}
    
    C -->|Segment 00-03| D1[Spark Executor 1]
    C -->|Segment 04-07| D2[Spark Executor 2]
    
    D1 -->|STFT + Classification| E((Event Aggregator))
    D2 -->|STFT + Classification| E
    
    E -->|Alert Lifecycle| F[HDFS/SQLite Archive]
    E -->|Real-Time Broadcast| G[FastAPI WebSocket]
    
    G <-->|Diff State Updates| H[React Operations Dashboard]
```

---

## 🛠 The Technology Stack

### Backend Stack
*   **Python 3.10+**: Core logic, physics generation, and DSP.
*   **NumPy**: Heavy matrix math, FFT generation, phase unwrapping algorithms.
*   **FastAPI / Uvicorn**: Asynchronous event looping and REST / WebSocket API.
*   **Pydantic**: Enforcing strict typing and simulating `Avro/Protobuf` payload schemas.
*   **SQLite3**: Used locally to simulate the `Hive / HDFS / Parquet` analytical cold-storage layer.
*   **AsyncIO**: Handles the massive concurrency requirement between the generator, broker, and consumer threads natively on 1 core.

### Frontend Stack
*   **React 18**: Component hydration and core architecture.
*   **Vite**: Ultra-fast build tool optimizing development HMR.
*   **HTML5 `<canvas>`**: Used specifically for the Waveform, Spectrogram, and Track Heatmap arrays to bypass DOM manipulation bottlenecks.
*   **Recharts**: Powers the historical metrics tracking via SVG layers.
*   **Vanilla CSS3**: Strict industrial theming avoiding the bloat of external styling libraries like Tailwind to maximize render speed.

---

## 💾 Data Pipeline Breakdown

### 1. Edge Processing (`edge/processor.py`)
Hardware constraints dictate that interrogator huts connected to the railway do not have Gigabit internet. The edge nodes process raw data before sending it out. They conduct:
*   **Phase Unwrapping:** Reconstructing analog vibrational waves from bounded `+π / -π` optical limits.
*   **Bandpass Filtering:** Stripping static thermal shifts (Low Pass) and optical artifacts (High Pass).

### 2. Partitioned Ingestion (`broker/kafka_abstraction.py`)
The pipeline emulates **Apache Kafka**. Data is grouped into 500ms geographic batches and published to explicitly assigned Partitions (e.g., Partition 2 handles km 10 through 15). If the Stream Processor falls behind, the broker enables **Backpressure**, dropping packets to a Dead Letter Queue (DLQ) rather than allowing OOM exceptions to crash the application.

### 3. Stream Processor (`stream/spark_processor.py`)
Emulating **Apache Spark Structured Streaming**. It uses a highly parallelizable stateless paradigm. By calculating a Short-Time Fourier Transform (STFT), it analyzes the spectral energy (dBFS) across specific frequency bands to distinguish between baseline environmental noise and severe physical events. 

---

## 🧮 Synthetic Physics Engine

Because real DAS optical hardware is proprietary and exceedingly expensive, `simulator/das_generator.py` mathematically constructs multi-channel acoustic signals based on actual civil engineering physics parameters:
*   **Normal Train Pass (`SEV 0`):** Creates massive amplitude spikes characterized by broad-spectrum low-frequency rumbling that travels physically across the array indices (miles per hour corresponding to array positional shifts).
*   **Track Anomaly (`SEV 3`):** Synthesizes momentary, high-frequency transients restricted to specific singular 1-meter array indices exactly as wheel bogeys strike the fracture.
*   **Rockfall Debris (`SEV 5`):** Creates asymmetrical impact shockwaves (high crest factor) immediately bleeding out into ground attenuation.

---

## 🖥 Dashboard Operations

RAILSENSE features a suite of 5 dedicated operational control views:

1.  **Corridor Operations (`/`)**: A holistic digital twin of the 40km rail section. Maps live train locations, risk heatmaps per 5km partition, Kafka pressures, and the master live event feed.
2.  **Signal Drilldown (`/drilldown`)**: Visualizes the raw Time-Domain microstrain alongside the STFT frequency Spectrogram, providing data scientists exact classification reasoning (Peak Freq, Energy Deviations).
3.  **Historical Analytics (`/analytics`)**: Interfaces with the SQLite archive, providing sorting, querying, and bar-chart graphing (identifying persistent anomaly geographical hotspots).
4.  **Alert Management (`/alerts`)**: A rigid workflow terminal designed to force safety operators to `Acknowledge`, `Escalate`, or `Resolve` severe classifications manually, logging their actions to a secure audit trail.
5.  **System Observability (`/system`)**: A DevOps performance readout graphing live Python processing latency, API throughput constraints, and Edge memory usage profiles.

---

## 📈 Scalability Path

This project serves as a perfect blueprint that can progressively scale into enterprise infrastructure configurations without requiring code architecture rewrites. 

| Phase | Sensing | Edge Compute | Transit Bus | Processing Layer | Data Lake |
|---|---|---|---|---|---|
| **Local Prototype** | Python Physics Simulator | Python Process | Python `asyncio.Queue` (8 Partitions) | NumPy Baseline Classifiers | Local SQLite (10 GB) |
| **Regional Pilot** | 1 Physical OptaSense ODH4 | Hardware ARM Gateways via C++ | Real Apache Kafka Cluster (16 Partitions) | Apache Flink | On-Prem HDFS + Parquet (100 TB) |
| **National Track Network** | Dozens of Interrogators | Kubernetes Edge Compute | Managed Confluent Kafka (256+ Partitions) | Spark Structured Streaming + GPU CNNs | Cloud Object Storage (PB scale) |

---

## 📁 Directory Structure
```text
railway-shm/
├── backend/
│   ├── alerts/          # Alert lifecycle state machine
│   ├── archive/         # TSDB implementation via SQLite
│   ├── broker/          # Async message queuing 
│   ├── edge/            # Bandpass / Phase modulation Simulation
│   ├── models/          # Payload Schemas (Kafka serialization equivalent)
│   ├── simulator/       # Acoustic waveform mathematics
│   ├── stream/          # Feature extraction & classification (STFT)
│   ├── pipeline.py      # Main pipeline orchestration loop (500ms tick)
│   ├── config.py        # System-wide operational constants
│   └── main.py          # FastAPI application / Socket routing
├── frontend/
│   ├── src/
│   │   ├── components/  # Complex canvas renderers & shell layouts
│   │   ├── hooks/       # Bi-directional WebSocket automations
│   │   ├── pages/       # Core application views (Drilldown, Analytics etc.)
│   │   ├── utils/       # Axios API integration & data formatters
│   │   ├── App.jsx      # Global React Context provider
│   │   └── index.css    # Centralized industrial dark styling
│   └── package.json     # Node configurations
└── README.md
```
