"""Compatibility entry point for installed local reading skills."""
import runpy

if __name__ == "__main__":
    runpy.run_module("reader.knowledge.reading_bridge", run_name="__main__")
