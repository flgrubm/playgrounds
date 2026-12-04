// SPDX-License-Identifier: 0BSD
//! The λ-calculus as a language package's worker, in Rust: `Worker::handle`
//! takes one JSON-RPC message and returns the messages to post. `server.js`,
//! the worker's script, does the posting. wasm-bindgen builds the glue
//! between the two (`--target no-modules`).

use wasm_bindgen::prelude::*;

pub mod lambda;
pub mod server;

#[wasm_bindgen]
#[derive(Default)]
pub struct Worker(server::Server);

#[wasm_bindgen]
impl Worker {
    #[wasm_bindgen(constructor)]
    pub fn new() -> Worker {
        Worker::default()
    }

    /// One message in, the messages to send out, in order.
    pub fn handle(&mut self, message: &str) -> Vec<String> {
        self.0.handle(message)
    }
}
