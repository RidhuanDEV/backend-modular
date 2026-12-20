import asyncio

import pytest

from app.modules.notifications.service import uninterrupted


async def test_a_query_finishes_after_the_client_leaves() -> None:
    started, returned = asyncio.Event(), asyncio.Event()

    async def query() -> None:
        started.set()
        await asyncio.sleep(0.01)
        returned.set()

    client = asyncio.create_task(uninterrupted(query()))
    await started.wait()
    client.cancel()
    with pytest.raises(asyncio.CancelledError):
        await client
    await asyncio.wait_for(returned.wait(), timeout=1)
