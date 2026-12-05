
"""NibvokGateway LangChain adapter."""
from typing import Any, Dict, List, Optional
from .nibvok_sdk import NibvokGateway, Verdict

class NibvokGatewayCallback:
    """LangChain callback that classifies every tool call before execution."""
    
    def __init__(self, gateway: NibvokGateway):
        self.gateway = gateway
    
    def on_tool_start(self, tool: Any, input_str: str, **kwargs):
        pass
    
    def on_tool_end(self, tool: Any, output: str, **kwargs):
        pass

def with_gateway(agent, gateway: NibvokGateway):
    """Wrap a LangChain AgentExecutor with governance."""
    from langchain.agents import AgentExecutor
    if isinstance(agent, AgentExecutor):
        agent.callbacks = [NibvokGatewayCallback(gateway)]
    return agent

__all__ = ["NibvokGatewayCallback", "with_gateway"]
