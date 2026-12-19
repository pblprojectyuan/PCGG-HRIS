"""QMODSIM: quantitative models and simulations for biometric attendance & payroll.

Layers (strictly decoupled):
    qmodsim.models      pure mathematics (no randomness, no I/O, no plotting)
    qmodsim.simulation  stochastic engines that consume the models
    qmodsim.reporting   plots and text/JSON output
"""

__version__ = "1.0.0"
