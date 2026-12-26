import pytest

from ajedrez_ingest import db


@pytest.fixture
def con():
    c = db.connect(":memory:")
    yield c
    c.close()
