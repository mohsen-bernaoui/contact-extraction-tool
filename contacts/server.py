"""Run with: uvicorn contacts.server:app"""
from .api import create_app

app = create_app()
