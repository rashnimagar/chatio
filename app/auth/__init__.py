from flask import Blueprint

auth = Blueprint('auth', __name__, template_folder='templates')

#import routes to register them with the blueprint
from . import routes