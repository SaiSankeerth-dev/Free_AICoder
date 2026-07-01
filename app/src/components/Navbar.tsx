import React from 'react';

const Navbar = () => {
  return (
    <nav className="fixed top-0 left-0 right-0 z-50 bg-black/20 backdrop-blur-md border-b border-white/10">
      <div className="container mx-auto px-4 py-3 flex items-center justify-between">
        <div className="flex items-center space-x-2">
          <div className="w-8 h-8 bg-gradient-to-r from-purple-500 to-blue-500 rounded-full"></div>
          <span className="text-xl font-bold text-white">Galaxy</span>
        </div>

        <div className="hidden md:flex items-center space-x-8">
          <a href="#hero" className="text-gray-300 hover:text-white transition-colors duration-200">Home</a>
          <a href="#features" className="text-gray-300 hover:text-white transition-colors duration-200">Features</a>
          <a href="#pricing" className="text-gray-300 hover:text-white transition-colors duration-200">Pricing</a>
          <a href="#faq" className="text-gray-300 hover:text-white transition-colors duration-200">FAQ</a>
        </div>

        <div className="flex items-center space-x-4">
          <button className="px-4 py-2 text-gray-300 hover:text-white transition-colors duration-200 hidden md:block">
            Sign In
          </button>
          <button className="px-4 py-2 bg-gradient-to-r from-purple-600 to-blue-600 text-white rounded-lg hover:from-purple-700 hover:to-blue-700 transition-all duration-200 shadow-lg hover:shadow-xl">
            Get Started
          </button>
        </div>
      </div>
    </nav>
  );
};

export default Navbar;
